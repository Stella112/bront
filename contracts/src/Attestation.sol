// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {PQAuth} from "./PQAuth.sol";
import {ReleaseRegistry} from "./ReleaseRegistry.sol";
import {FleetRegistry} from "./FleetRegistry.sol";

/// @title Attestation — on-chain challenge, ML-DSA-87 answer over (challenge, firmware version, manifest hash)
/// @notice The contract issues a single-use challenge that expires after `challengeBlocks` blocks. The machine
///         answers with an ML-DSA-87 signature over the challenge, the version it runs and the MANIFEST HASH of
///         the software it actually runs (the VPS agents hash their own built artifact at start-up). Both must
///         match an approved, non-revoked release of the machine's device class.
///         v3 (9.1): attesting a release recalled with severity 2, or any version at or below the class's recall
///         floor, reverts ReleaseRecalled — machines recover only with a strictly newer approved release.
contract Attestation is PQAuth {
    bytes32 public constant ATTEST_TYPEHASH =
        keccak256("Attest(bytes32 machineId,uint32 version,bytes32 manifestHash,bytes32 challenge)");

    struct Challenge {
        bytes32 machineId;
        uint64 expiresAtBlock;
        bool used;
    }

    ReleaseRegistry public immutable releases;
    FleetRegistry public immutable fleet;
    uint64 public immutable challengeBlocks;

    uint256 public challengeCounter;
    mapping(bytes32 => Challenge) public challenges;
    mapping(bytes32 => uint64) public lastFreshAt; // machineId => block.timestamp of last good attestation
    mapping(bytes32 => uint32) public firmwareVersion; // machineId => attested version
    mapping(bytes32 => bytes32) public firmwareManifest; // machineId => attested manifest hash
    mapping(bytes32 => uint256) public lastReleaseId; // machineId => releaseId it last attested

    error UnknownMachine();
    error MachineRevoked();
    error UnknownChallenge();
    error ChallengeUsed();
    error ChallengeExpired(uint64 expiresAtBlock);
    error FirmwareNotApproved(uint32 version);
    error ReleaseRecalled();

    event ChallengeIssued(bytes32 indexed machineId, bytes32 challenge, uint64 expiresAtBlock);
    event Attested(bytes32 indexed machineId, uint32 version, bytes32 manifestHash, bytes32 challenge);

    constructor(ReleaseRegistry releases_, FleetRegistry fleet_, uint64 challengeBlocks_) {
        releases = releases_;
        fleet = fleet_;
        challengeBlocks = challengeBlocks_;
    }

    function requestChallenge(bytes32 machineId) external returns (bytes32 challenge) {
        FleetRegistry.Machine memory m = fleet.getMachine(machineId);
        if (!m.registered) revert UnknownMachine();
        if (m.revoked) revert MachineRevoked();
        challenge = keccak256(abi.encode(machineId, block.number, challengeCounter++, address(this)));
        uint64 expires = uint64(block.number) + challengeBlocks;
        challenges[challenge] = Challenge(machineId, expires, false);
        emit ChallengeIssued(machineId, challenge, expires);
    }

    function submitAttestation(
        bytes32 machineId,
        uint32 version,
        bytes32 manifestHash,
        bytes32 challenge,
        bytes calldata machinePubkey,
        bytes calldata sig
    ) external {
        FleetRegistry.Machine memory m = fleet.getMachine(machineId);
        if (!m.registered) revert UnknownMachine();
        if (m.revoked) revert MachineRevoked();
        Challenge storage c = challenges[challenge];
        if (c.machineId != machineId) revert UnknownChallenge();
        if (c.used) revert ChallengeUsed();
        if (block.number > c.expiresAtBlock) revert ChallengeExpired(c.expiresAtBlock);
        bytes32 approved = releases.approvedManifest(m.deviceClass, version);
        if (approved == bytes32(0) || approved != manifestHash) revert FirmwareNotApproved(version);
        (, uint256 releaseId) = releases.approvedReleaseId(m.deviceClass, version);
        if (releases.isBlockedByRecall(releaseId) || version <= releases.recallFloor(m.deviceClass)) revert ReleaseRecalled();
        _verifyPQ(
            machinePubkey,
            m.machineKeyHash,
            abi.encode(DOMAIN, block.chainid, address(this), ATTEST_TYPEHASH, machineId, version, manifestHash, challenge),
            sig
        );
        c.used = true;
        lastFreshAt[machineId] = uint64(block.timestamp);
        firmwareVersion[machineId] = version;
        firmwareManifest[machineId] = manifestHash;
        lastReleaseId[machineId] = releaseId;
        emit Attested(machineId, version, manifestHash, challenge);
    }
}
