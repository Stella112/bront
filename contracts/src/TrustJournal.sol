// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {ReleaseRegistry} from "./ReleaseRegistry.sol";
import {FleetRegistry} from "./FleetRegistry.sol";
import {FixChannel} from "./FixChannel.sol";
import {Strings} from "@openzeppelin/contracts/utils/Strings.sol";

/// @title TrustJournal — the trust record on both lanes (change order 10.5)
/// @notice Forwards the role-signed (ML-DSA-87) trust actions — machine revocation, release recall, sealed-fix
///         publication — to the BRONT registries AND, in the same transaction, writes a journal entry on QoreChain's
///         Native lane (CosmWasm) through the Cross-VM bridge precompile at 0x…0901. If the Native write fails, the
///         whole transaction reverts, the EVM action included (atomic). The registries authorise by ML-DSA-87
///         signature, not by msg.sender, so forwarding through this contract changes nothing about who may act.
/// @dev Bridge: `executeCrossVMCall(uint8 targetVM, string targetContract, bytes payload) returns (bytes)`, targetVM 1 =
///      CosmWasm (qorechain/qorechain-core docs/CROSSVM.md). Only governance-allowlisted Native contracts are reachable;
///      Diana's code upload is closed (`code_upload_access = Nobody`), so the journal is the allowlisted, append-only
///      `qday-receipts` book from the official Workshop 3 (qorechain/build-before-qday workshop-3/02-cross-vm, governance
///      proposal 40): `{"record":{"note":"..."}}`, 1–140 characters, the sender recorded as this contract's qor1 account.
///      A call to a non-contract "succeeds" with empty data (Workshop 3 README), so empty data is treated as failure.
contract TrustJournal {
    address internal constant BRIDGE = address(uint160(0x0901));
    uint8 internal constant NATIVE_VM = 1;

    ReleaseRegistry public immutable releases;
    FleetRegistry public immutable fleet;
    FixChannel public immutable fixes;
    string public receipts; // the Native journal contract (qor1…)
    uint256 public entries;

    error JournalWriteFailed(bytes reason);

    event Journaled(uint256 indexed entry, string kind, bytes32 indexed ref, string note, bytes nativeReceipt);

    constructor(ReleaseRegistry releases_, FleetRegistry fleet_, FixChannel fixes_, string memory receipts_) {
        releases = releases_;
        fleet = fleet_;
        fixes = fixes_;
        receipts = receipts_;
    }

    /// @notice Operator-signed revocation + journal entry, atomically.
    function revokeMachine(bytes32 machineId, bytes calldata operatorPubkey, uint256 nonce, uint256 deadline, bytes calldata sig) external {
        fleet.revokeMachine(machineId, operatorPubkey, nonce, deadline, sig);
        _journal("revoke", machineId, string.concat("BRONT revoke machine ", _short(machineId)));
    }

    /// @notice One recall vote; when it completes the 2-of-3 recall, the recall is journaled in the same transaction.
    function recallRelease(
        uint256 releaseId,
        bytes32 reasonHash,
        uint8 severity,
        uint8 role,
        bytes calldata pubkey,
        uint256 nonce,
        uint256 deadline,
        bytes calldata sig
    ) external {
        releases.recallRelease(releaseId, reasonHash, severity, role, pubkey, nonce, deadline, sig);
        if (releases.getRelease(releaseId).recalled) {
            _journal(
                "recall",
                bytes32(releaseId),
                string.concat("BRONT recall release ", Strings.toString(releaseId), " severity ", Strings.toString(severity), " reason ", _short(reasonHash))
            );
        }
    }

    /// @notice One publishFix vote; when it completes 2-of-3, the sealed fix is journaled in the same transaction.
    function publishFix(
        uint256 recalledReleaseId,
        uint256 fixedReleaseId,
        bytes32 envelopeHash,
        bytes32 recipientsHash,
        uint32 recipientCount,
        string calldata vaultUri,
        uint8 role,
        bytes calldata pubkey,
        uint256 nonce,
        uint256 deadline,
        bytes calldata sig
    ) external {
        bytes32 fixId = fixes.publishFix(
            recalledReleaseId, fixedReleaseId, envelopeHash, recipientsHash, recipientCount, vaultUri, role, pubkey, nonce, deadline, sig
        );
        if (fixes.getFix(fixId).publishedAt != 0) {
            _journal(
                "fix",
                fixId,
                string.concat("BRONT fix ", _short(fixId), " release ", Strings.toString(recalledReleaseId), " to ", Strings.toString(fixedReleaseId))
            );
        }
    }

    /// @notice Demonstrates atomicity: revokes, then asks the Native journal to fail on purpose ({"fail":{}}). The
    ///         bridge reverts, so the revocation is undone too — the machine stays active. Always reverts.
    function revokeThenFailNative(bytes32 machineId, bytes calldata operatorPubkey, uint256 nonce, uint256 deadline, bytes calldata sig) external {
        fleet.revokeMachine(machineId, operatorPubkey, nonce, deadline, sig);
        _bridge(bytes('{"fail":{}}'));
    }

    function _journal(string memory kind, bytes32 ref, string memory note) internal {
        bytes memory nativeReceipt = _bridge(bytes(string.concat('{"record":{"note":"', note, '"}}')));
        uint256 n = ++entries;
        emit Journaled(n, kind, ref, note, nativeReceipt);
    }

    function _bridge(bytes memory payload) internal returns (bytes memory result) {
        (bool ok, bytes memory ret) =
            BRIDGE.call(abi.encodeWithSignature("executeCrossVMCall(uint8,string,bytes)", NATIVE_VM, receipts, payload));
        if (!ok || ret.length == 0) revert JournalWriteFailed(ret);
        result = abi.decode(ret, (bytes));
    }

    /// @dev first 8 bytes as 0x-hex (keeps the note under the journal's 140-character limit)
    function _short(bytes32 x) internal pure returns (string memory) {
        return Strings.toHexString(uint256(x) >> 192, 8);
    }
}
