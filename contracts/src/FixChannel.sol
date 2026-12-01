// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {PQAuth} from "./PQAuth.sol";
import {ReleaseRegistry} from "./ReleaseRegistry.sol";
import {FleetRegistry} from "./FleetRegistry.sol";

/// @title FixChannel — on-chain evidence of when a sealed fix reached the fleet (change order 9.3)
/// @notice After a release is recalled, 2-of-3 roles publish a fix: the hash of an ML-KEM-1024 sealed envelope
///         (QoreSeal) that only the listed recipient machines can open, pointing at an APPROVED newer release.
///         Each machine that opened and installed it acknowledges with its ML-DSA-87 key and the manifest hash
///         it installed. This records recall time, publish time and per-machine install time as evidence.
contract FixChannel is PQAuth {
    bytes32 public constant PUBLISH_FIX_TYPEHASH = keccak256(
        "PublishFix(uint256 recalledReleaseId,uint256 fixedReleaseId,bytes32 envelopeHash,bytes32 recipientsHash,uint32 recipientCount,string vaultUri,uint8 role,uint256 nonce,uint256 deadline)"
    );
    bytes32 public constant ACK_FIX_TYPEHASH = keccak256(
        "AckFix(bytes32 machineId,bytes32 fixId,bytes32 installedManifestHash,uint256 nonce,uint256 deadline)"
    );

    struct Fix {
        uint256 recalledReleaseId;
        uint256 fixedReleaseId;
        bytes32 envelopeHash;
        bytes32 recipientsHash;
        uint32 recipientCount;
        string vaultUri;
        uint8 voteMask;
        uint64 publishedAt; // 0 until 2 roles signed
        uint32 acks;
    }

    ReleaseRegistry public immutable releases;
    FleetRegistry public immutable fleet;
    mapping(bytes32 => Fix) internal _fixes;
    mapping(bytes32 => mapping(bytes32 => uint64)) public ackedAt; // fixId => machineId => timestamp
    mapping(bytes32 => uint64[]) internal _ackDelays; // seconds from publish to ack
    bytes32[] public fixIds;
    /// QCAI audit #1 (LOW, fixStats unbounded loop): a fix names at most this many recipients, and no more acks than
    /// recipients are accepted, so the on-chain median sort in fixStats is bounded.
    uint32 public constant MAX_FIX_RECIPIENTS = 256;

    error InvalidRole();
    error RoleAlreadySigned(uint8 role);
    error NotRecalled();
    error FixedReleaseNotApproved();
    error AlreadyPublished();
    error UnknownFix();
    error NotPublished();
    error UnknownMachine();
    error MachineRevoked();
    error WrongManifest();
    error WrongDeviceClass();
    error AlreadyAcked();
    error InvalidRecipientCount();
    error AllRecipientsAcked();

    event FixVote(bytes32 indexed fixId, uint8 indexed role);
    event FixPublished(bytes32 indexed fixId, uint256 indexed recalledReleaseId, uint256 indexed fixedReleaseId, bytes32 envelopeHash, string vaultUri);
    event FixAcked(bytes32 indexed fixId, bytes32 indexed machineId, bytes32 installedManifestHash, uint64 delaySeconds);

    constructor(ReleaseRegistry releases_, FleetRegistry fleet_) {
        releases = releases_;
        fleet = fleet_;
    }

    function fixIdOf(uint256 recalledReleaseId, uint256 fixedReleaseId, bytes32 envelopeHash) public pure returns (bytes32) {
        return keccak256(abi.encode(recalledReleaseId, fixedReleaseId, envelopeHash));
    }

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
    ) external returns (bytes32 fixId) {
        if (role > 2) revert InvalidRole();
        if (recipientCount == 0 || recipientCount > MAX_FIX_RECIPIENTS) revert InvalidRecipientCount();
        ReleaseRegistry.Release memory bad = releases.getRelease(recalledReleaseId);
        if (!bad.recalled) revert NotRecalled();
        ReleaseRegistry.Release memory good = releases.getRelease(fixedReleaseId);
        if (!releases.isApproved(good.deviceClass, good.version) || good.deviceClass != bad.deviceClass) revert FixedReleaseNotApproved();
        fixId = fixIdOf(recalledReleaseId, fixedReleaseId, envelopeHash);
        Fix storage f = _fixes[fixId];
        if (f.publishedAt != 0) revert AlreadyPublished();
        uint8 bit = uint8(1 << role);
        if (f.voteMask & bit != 0) revert RoleAlreadySigned(role);
        _checkDeadline(deadline);
        bytes32 keyHash = releases.roleKeyHash(role);
        _useNonce(keyHash, nonce);
        _verifyPQ(
            pubkey,
            keyHash,
            abi.encode(
                DOMAIN, block.chainid, address(this), PUBLISH_FIX_TYPEHASH,
                recalledReleaseId, fixedReleaseId, envelopeHash, recipientsHash, recipientCount, vaultUri, role, nonce, deadline
            ),
            sig
        );
        if (f.voteMask == 0) {
            f.recalledReleaseId = recalledReleaseId;
            f.fixedReleaseId = fixedReleaseId;
            f.envelopeHash = envelopeHash;
            f.recipientsHash = recipientsHash;
            f.recipientCount = recipientCount;
            f.vaultUri = vaultUri;
        }
        f.voteMask |= bit;
        emit FixVote(fixId, role);
        if (_popcount(f.voteMask) >= 2) {
            f.publishedAt = uint64(block.timestamp);
            fixIds.push(fixId);
            emit FixPublished(fixId, recalledReleaseId, fixedReleaseId, envelopeHash, vaultUri);
        }
    }

    /// @notice The machine confirms it opened the sealed fix and installed exactly the approved fixed release.
    function ackFix(
        bytes32 machineId,
        bytes32 fixId,
        bytes32 installedManifestHash,
        uint256 nonce,
        uint256 deadline,
        bytes calldata machinePubkey,
        bytes calldata sig
    ) external {
        Fix storage f = _fixes[fixId];
        if (f.voteMask == 0) revert UnknownFix();
        if (f.publishedAt == 0) revert NotPublished();
        FleetRegistry.Machine memory m = fleet.getMachine(machineId);
        if (!m.registered) revert UnknownMachine();
        if (m.revoked) revert MachineRevoked();
        ReleaseRegistry.Release memory good = releases.getRelease(f.fixedReleaseId);
        if (m.deviceClass != good.deviceClass) revert WrongDeviceClass();
        if (installedManifestHash != good.manifestHash) revert WrongManifest();
        if (ackedAt[fixId][machineId] != 0) revert AlreadyAcked();
        if (f.acks >= f.recipientCount) revert AllRecipientsAcked();
        _checkDeadline(deadline);
        _useNonce(m.machineKeyHash, nonce);
        _verifyPQ(
            machinePubkey,
            m.machineKeyHash,
            abi.encode(DOMAIN, block.chainid, address(this), ACK_FIX_TYPEHASH, machineId, fixId, installedManifestHash, nonce, deadline),
            sig
        );
        ackedAt[fixId][machineId] = uint64(block.timestamp);
        f.acks += 1;
        uint64 delay = uint64(block.timestamp) - f.publishedAt;
        _ackDelays[fixId].push(delay);
        emit FixAcked(fixId, machineId, installedManifestHash, delay);
    }

    function getFix(bytes32 fixId) external view returns (Fix memory) {
        return _fixes[fixId];
    }

    function fixCount() external view returns (uint256) {
        return fixIds.length;
    }

    /// @return recipients number of sealed recipients, acks acknowledgements so far,
    ///         recallToPublish seconds from recall to publication, medianAckDelay median seconds from publish to ack
    function fixStats(bytes32 fixId) external view returns (uint32 recipients, uint32 acks, uint64 recallToPublish, uint64 medianAckDelay) {
        Fix storage f = _fixes[fixId];
        if (f.publishedAt == 0) revert NotPublished();
        ReleaseRegistry.Release memory bad = releases.getRelease(f.recalledReleaseId);
        recipients = f.recipientCount;
        acks = f.acks;
        recallToPublish = f.publishedAt - bad.recalledAt;
        uint64[] memory d = _ackDelays[fixId];
        if (d.length > 0) {
            for (uint256 i = 1; i < d.length; i++) {
                uint64 v = d[i];
                uint256 j = i;
                while (j > 0 && d[j - 1] > v) {
                    d[j] = d[j - 1];
                    j--;
                }
                d[j] = v;
            }
            medianAckDelay = d[d.length / 2];
        }
    }

    function _popcount(uint8 m) internal pure returns (uint8 c) {
        while (m != 0) {
            c += m & 1;
            m >>= 1;
        }
    }
}
