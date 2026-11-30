// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Test} from "forge-std/Test.sol";
import {ReleaseRegistry} from "../../src/ReleaseRegistry.sol";
import {FleetRegistry} from "../../src/FleetRegistry.sol";
import {Attestation} from "../../src/Attestation.sol";
import {MachineWallet} from "../../src/MachineWallet.sol";
import {IERC20} from "../../src/interfaces/IERC20.sol";

/// TEST MOCK of QoreChain's pqcVerify precompile (0x…0A01). NOT ML-DSA: a signature is "valid" iff it equals
/// keccak256(pubkey ‖ message). Unit tests only — real ML-DSA-87 is exercised by the live test and on testnet.
contract MockPQCVerify {
    function pqcVerify(bytes calldata pubkey, bytes calldata sig, bytes calldata message) external pure returns (bool) {
        return sig.length == 32 && bytes32(sig) == keccak256(abi.encodePacked(pubkey, message));
    }
}

/// TEST-ONLY ERC-20 standing in for fUSD in unit tests.
contract MockERC20 {
    mapping(address => uint256) public balanceOf;
    mapping(address => mapping(address => uint256)) public allowance;

    function mint(address to, uint256 amount) external {
        balanceOf[to] += amount;
    }

    function approve(address spender, uint256 amount) external returns (bool) {
        allowance[msg.sender][spender] = amount;
        return true;
    }

    function transfer(address to, uint256 amount) external returns (bool) {
        balanceOf[msg.sender] -= amount;
        balanceOf[to] += amount;
        return true;
    }

    function transferFrom(address from, address to, uint256 amount) external returns (bool) {
        allowance[from][msg.sender] -= amount;
        balanceOf[from] -= amount;
        balanceOf[to] += amount;
        return true;
    }
}

abstract contract BrontBase is Test {
    address internal constant PQC = address(uint160(0x0A01));
    string internal constant DOMAIN = "BRONT";

    bytes32 internal constant ROBOT = keccak256("robot-class/charging-v1");
    uint32 internal constant V1_1 = 1_001_000;
    uint32 internal constant V1_3 = 1_003_000;
    uint32 internal constant V1_4 = 1_004_000;
    uint64 internal constant CHALLENGE_BLOCKS = 200;
    uint256 internal constant FRESHNESS = 1 hours;
    uint256 internal constant DAILY_CAP = 50e6; // 50 fUSD (6 decimals)

    // Typehash strings duplicated on purpose (independent check; TypehashTest asserts equality with the contracts).
    bytes32 internal constant T_REGISTER_ROLE_KEY = keccak256("RegisterRoleKey(uint8 role,bytes32 keyHash)");
    bytes32 internal constant T_APPROVE_RELEASE = keccak256(
        "ApproveRelease(uint256 releaseId,bytes32 deviceClass,uint32 version,bytes32 manifestHash,uint8 role,uint256 nonce,uint256 deadline)"
    );
    bytes32 internal constant T_REVOKE_RELEASE =
        keccak256("RevokeRelease(uint256 releaseId,uint8 role,uint256 nonce,uint256 deadline)");
    bytes32 internal constant T_REGISTER_MACHINE = keccak256(
        "RegisterMachine(bytes32 machineId,bytes32 deviceClass,bytes32 machineKeyHash,uint256 nonce,uint256 deadline)"
    );
    bytes32 internal constant T_MACHINE_POP = keccak256("MachinePoP(bytes32 machineId,bytes32 machineKeyHash)");
    bytes32 internal constant T_REVOKE_MACHINE = keccak256("RevokeMachine(bytes32 machineId,uint256 nonce,uint256 deadline)");
    bytes32 internal constant T_ATTEST = keccak256("Attest(bytes32 machineId,uint32 version,bytes32 manifestHash,bytes32 challenge)");
    bytes32 internal constant T_SET_POLICY =
        keccak256("SetPolicy(bytes32 machineId,uint256 dailyCap,address[] payees,uint256 nonce,uint256 deadline)");
    bytes32 internal constant T_PAY_SERVICE =
        keccak256(
            "PayService(bytes32 machineId,uint32 version,bytes32 manifestHash,address payee,uint256 amount,uint256 nonce,uint256 deadline)"
        );

    struct Proposed {
        bytes32 deviceClass;
        uint32 version;
        bytes32 manifestHash;
    }

    /// cached so helpers make no external call before the target call (vm.expectRevert hits the NEXT call)
    mapping(uint256 => Proposed) internal proposed;
    /// firmware each test machine last attested (tracked locally for the same reason)
    mapping(bytes32 => uint32) internal attestedVersion;

    ReleaseRegistry internal releases;
    FleetRegistry internal fleet;
    Attestation internal attestation;
    MachineWallet internal wallet;
    MockERC20 internal token;

    bytes internal makerPk = bytes("TEST maker ML-DSA public key");
    bytes internal auditorPk = bytes("TEST auditor ML-DSA public key");
    bytes internal operatorPk = bytes("TEST operator ML-DSA public key");
    bytes internal attackerPk = bytes("TEST attacker ML-DSA public key");

    address internal charger = makeAddr("charging-station");
    uint256 internal nextNonce = 1;

    function setUp() public virtual {
        vm.etch(PQC, type(MockPQCVerify).runtimeCode);
        vm.warp(1_800_000_000);
        vm.roll(1_000);
        releases = new ReleaseRegistry();
        _registerRole(0, makerPk);
        _registerRole(1, auditorPk);
        _registerRole(2, operatorPk);
        releases.lockRoles();
        fleet = new FleetRegistry(releases);
        attestation = new Attestation(releases, fleet, CHALLENGE_BLOCKS);
        token = new MockERC20();
        wallet = new MachineWallet(IERC20(address(token)), releases, fleet, attestation, FRESHNESS);
    }

    // ----- mock signing -----

    function _sig(bytes memory pk, bytes memory message) internal pure returns (bytes memory) {
        return abi.encodePacked(keccak256(abi.encodePacked(pk, message)));
    }

    function _deadline() internal view returns (uint256) {
        return block.timestamp + 1 hours;
    }

    function _nonce() internal returns (uint256) {
        return nextNonce++;
    }

    function _machinePk(bytes32 id) internal pure returns (bytes memory) {
        return abi.encodePacked("TEST machine ML-DSA public key ", id);
    }

    // ----- message builders (must mirror the contracts and packages/pq) -----

    function _registerRole(uint8 role, bytes memory pk) internal {
        bytes32 h = keccak256(pk);
        bytes memory m =
            abi.encode(DOMAIN, block.chainid, address(releases), T_REGISTER_ROLE_KEY, role, h);
        releases.registerRoleKey(role, pk, _sig(pk, m));
    }

    function _approve(uint256 id, uint8 role, bytes memory pk) internal {
        _approveAs(id, role, pk, pk);
    }

    /// signs with `signPk` but presents `presentPk`
    function _approveAs(uint256 id, uint8 role, bytes memory presentPk, bytes memory signPk) internal {
        Proposed memory r = proposed[id];
        uint256 n = _nonce();
        uint256 d = _deadline();
        bytes memory m = abi.encode(
            DOMAIN, block.chainid, address(releases), T_APPROVE_RELEASE,
            id, r.deviceClass, r.version, r.manifestHash, role, n, d
        );
        releases.approveRelease(id, role, presentPk, n, d, _sig(signPk, m));
    }

    function _revoke(uint256 id, uint8 role, bytes memory pk) internal {
        uint256 n = _nonce();
        uint256 d = _deadline();
        bytes memory m =
            abi.encode(DOMAIN, block.chainid, address(releases), T_REVOKE_RELEASE, id, role, n, d);
        releases.revokeRelease(id, role, pk, n, d, _sig(pk, m));
    }

    function _propose(uint32 version, bytes32 manifestHash) internal returns (uint256 id) {
        id = releases.proposeRelease(ROBOT, version, manifestHash);
        proposed[id] = Proposed(ROBOT, version, manifestHash);
    }

    /// manifest hash of the (test) software build for a version
    function _manifest(uint32 version) internal pure returns (bytes32) {
        return keccak256(abi.encode("manifest", version));
    }

    function _approvedRelease(uint32 version) internal returns (uint256 id) {
        id = _propose(version, _manifest(version));
        _approve(id, 0, makerPk);
        _approve(id, 1, auditorPk);
        releases.activateRelease(id);
    }

    function _registerMachine(bytes32 id) internal {
        bytes memory mpk = _machinePk(id);
        bytes32 mh = keccak256(mpk);
        uint256 n = _nonce();
        uint256 d = _deadline();
        bytes memory makerMsg = abi.encode(
            DOMAIN, block.chainid, address(fleet), T_REGISTER_MACHINE, id, ROBOT, mh, n, d
        );
        bytes memory popMsg = abi.encode(DOMAIN, block.chainid, address(fleet), T_MACHINE_POP, id, mh);
        fleet.registerMachine(id, ROBOT, mpk, makerPk, _sig(makerPk, makerMsg), _sig(mpk, popMsg), n, d);
    }

    function _revokeMachine(bytes32 id) internal {
        uint256 n = _nonce();
        uint256 d = _deadline();
        bytes memory m = abi.encode(DOMAIN, block.chainid, address(fleet), T_REVOKE_MACHINE, id, n, d);
        fleet.revokeMachine(id, operatorPk, n, d, _sig(operatorPk, m));
    }

    function _attestMsg(bytes32 id, uint32 version, bytes32 ch) internal view returns (bytes memory) {
        return _attestMsgM(id, version, _manifest(version), ch);
    }

    function _attestMsgM(bytes32 id, uint32 version, bytes32 manifest, bytes32 ch) internal view returns (bytes memory) {
        return abi.encode(DOMAIN, block.chainid, address(attestation), T_ATTEST, id, version, manifest, ch);
    }

    function _attest(bytes32 id, uint32 version) internal returns (bytes32 ch) {
        ch = attestation.requestChallenge(id);
        bytes memory mpk = _machinePk(id);
        attestation.submitAttestation(id, version, _manifest(version), ch, mpk, _sig(mpk, _attestMsg(id, version, ch)));
        attestedVersion[id] = version;
    }

    function _setPolicy(bytes32 id, uint256 cap, address[] memory payees) internal {
        uint256 n = _nonce();
        uint256 d = _deadline();
        bytes memory m = abi.encode(
            DOMAIN, block.chainid, address(wallet), T_SET_POLICY, id, cap, payees, n, d
        );
        wallet.setPolicy(id, cap, payees, operatorPk, n, d, _sig(operatorPk, m));
    }

    function _fund(bytes32 id, uint256 amount) internal {
        token.mint(address(this), amount);
        token.approve(address(wallet), amount);
        wallet.deposit(id, amount);
    }

    /// pay claiming to run the firmware the machine last attested
    function _pay(bytes32 id, address payee, uint256 amount) internal {
        uint32 v = attestedVersion[id];
        _payRunning(id, v, _manifest(v), payee, amount);
    }

    /// pay claiming to run (version, manifest) — used to test FirmwareMismatch
    function _payRunning(bytes32 id, uint32 version, bytes32 manifest, address payee, uint256 amount) internal {
        uint256 n = _nonce();
        uint256 d = _deadline();
        bytes memory mpk = _machinePk(id);
        bytes memory m = abi.encode(
            DOMAIN, block.chainid, address(wallet), T_PAY_SERVICE, id, version, manifest, payee, amount, n, d
        );
        wallet.payService(id, version, manifest, payee, amount, n, d, mpk, _sig(mpk, m));
    }

    function _payees() internal view returns (address[] memory p) {
        p = new address[](1);
        p[0] = charger;
    }

    /// registered, attested on v1.3, policy set, funded with 200 fUSD
    function _healthyMachine(bytes32 id) internal {
        _registerMachine(id);
        _attest(id, V1_3);
        _setPolicy(id, DAILY_CAP, _payees());
        _fund(id, 200e6);
    }
}
