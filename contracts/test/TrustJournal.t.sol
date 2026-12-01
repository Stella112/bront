// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {BrontBase} from "./utils/BrontBase.sol";
import {TrustJournal} from "../src/TrustJournal.sol";
import {FleetRegistry} from "../src/FleetRegistry.sol";
import {Strings} from "@openzeppelin/contracts/utils/Strings.sol";

/// TEST MOCK of the Cross-VM bridge precompile (0x…0901): records the last payload; a {"fail":{}} payload, or any
/// payload while `down` is set, reverts like a refused Native call. Real behaviour: qorechain-core docs/CROSSVM.md.
contract MockCrossVM {
    bytes public lastPayload;
    string public lastTarget;
    uint256 public calls;
    bool public down;

    function setDown(bool d) external {
        down = d;
    }

    function executeCrossVMCall(uint8 vm_, string calldata target, bytes calldata payload) external returns (bytes memory) {
        require(vm_ == 1, "targetVM must be 1 (CosmWasm)");
        if (down || keccak256(payload) == keccak256('{"fail":{}}')) revert("refused on purpose by the Native contract");
        lastPayload = payload;
        lastTarget = target;
        calls++;
        return abi.encodePacked('{"id":', bytes1(uint8(48 + calls)), "}");
    }
}

contract TrustJournalTest is BrontBase {
    address constant BRIDGE = address(uint160(0x0901));
    string constant RECEIPTS = "qor1xjayq5ev55tkzpml9klxwyshr7gdrha0nurha9jhm0f0gdckksgs3gltw8";
    bytes32 constant R1 = keccak256("robot-1");
    TrustJournal journal;
    MockCrossVM bridge;

    function setUp() public override {
        super.setUp();
        vm.etch(BRIDGE, type(MockCrossVM).runtimeCode);
        bridge = MockCrossVM(BRIDGE);
        journal = new TrustJournal(releases, fleet, fixes, RECEIPTS);
        _approvedRelease(V1_3);
        _registerMachine(R1);
    }

    function _revokeVia(function(bytes32, bytes memory, uint256, uint256, bytes memory) external f) internal {
        uint256 n = _nonce();
        uint256 d = _deadline();
        bytes memory m = abi.encode(DOMAIN, block.chainid, address(fleet), T_REVOKE_MACHINE, R1, n, d);
        f(R1, operatorPk, n, d, _sig(operatorPk, m));
    }

    function test_revocationIsJournaledOnBothLanes() public {
        _revokeVia(journal.revokeMachine);
        assertTrue(fleet.isRevoked(R1));
        assertEq(journal.entries(), 1);
        assertEq(bridge.calls(), 1);
        assertEq(bridge.lastTarget(), RECEIPTS);
        string memory short8 = Strings.toHexString(uint256(R1) >> 192, 8);
        assertEq(string(bridge.lastPayload()), string.concat('{"record":{"note":"BRONT revoke machine ', short8, '"}}'));
    }

    function test_nativeFailureRevertsTheEvmAction() public {
        bridge.setDown(true);
        vm.expectRevert(abi.encodeWithSelector(TrustJournal.JournalWriteFailed.selector, _errorBytes("refused on purpose by the Native contract")));
        _revokeVia(journal.revokeMachine);
        assertFalse(fleet.isRevoked(R1), "the revocation was undone with the failed Native write");
        assertEq(journal.entries(), 0);
    }

    function test_forcedNativeFailureDemoAlwaysReverts() public {
        vm.expectRevert(abi.encodeWithSelector(TrustJournal.JournalWriteFailed.selector, _errorBytes("refused on purpose by the Native contract")));
        _revokeVia(journal.revokeThenFailNative);
        assertFalse(fleet.isRevoked(R1));
    }

    function test_emptyBridgeAnswerIsAFailure() public {
        vm.etch(BRIDGE, hex"00"); // STOP: a call "succeeds" with empty data
        vm.expectRevert(abi.encodeWithSelector(TrustJournal.JournalWriteFailed.selector, bytes("")));
        _revokeVia(journal.revokeMachine);
        assertFalse(fleet.isRevoked(R1));
    }

    function test_recallJournaledOnlyWhenComplete() public {
        uint256 id = 0;
        bytes32 reason = keccak256("advisory");
        for (uint8 role = 0; role < 2; role++) {
            bytes memory pk = role == 0 ? makerPk : auditorPk;
            uint256 n = _nonce();
            uint256 d = _deadline();
            bytes memory m = abi.encode(DOMAIN, block.chainid, address(releases), T_RECALL_RELEASE, id, reason, uint8(2), role, n, d);
            journal.recallRelease(id, reason, 2, role, pk, n, d, _sig(pk, m));
            assertEq(journal.entries(), role == 0 ? 0 : 1);
        }
        assertTrue(releases.getRelease(id).recalled);
    }

    function test_journalDoesNotBypassSignatures() public {
        uint256 n = _nonce();
        uint256 d = _deadline();
        bytes memory m = abi.encode(DOMAIN, block.chainid, address(fleet), T_REVOKE_MACHINE, R1, n, d);
        vm.expectRevert();
        journal.revokeMachine(R1, operatorPk, n, d, _sig(attackerPk, m));
        assertFalse(fleet.isRevoked(R1));
    }

    function _errorBytes(string memory reason) internal pure returns (bytes memory) {
        return abi.encodeWithSignature("Error(string)", reason);
    }

    FleetRegistry internal _unused;
}
