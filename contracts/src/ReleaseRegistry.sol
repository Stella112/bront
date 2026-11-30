// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {PQAuth} from "./PQAuth.sol";

/// @title ReleaseRegistry — firmware releases approved by 2-of-3 ML-DSA-87 roles
/// @notice A release (device class, version, manifest hash) is approved only after two DISTINCT roles
///         (maker, auditor, operator) sign it with ML-DSA-87. Versions per device class only go up.
///         A revocation also needs 2-of-3; once revoked, a release is never approved again.
contract ReleaseRegistry is PQAuth {
    uint8 public constant MAKER = 0;
    uint8 public constant AUDITOR = 1;
    uint8 public constant OPERATOR = 2;

    bytes32 public constant REGISTER_ROLE_KEY_TYPEHASH = keccak256("RegisterRoleKey(uint8 role,bytes32 keyHash)");
    bytes32 public constant APPROVE_RELEASE_TYPEHASH = keccak256(
        "ApproveRelease(uint256 releaseId,bytes32 deviceClass,uint32 version,bytes32 manifestHash,uint8 role,uint256 nonce,uint256 deadline)"
    );
    bytes32 public constant REVOKE_RELEASE_TYPEHASH =
        keccak256("RevokeRelease(uint256 releaseId,uint8 role,uint256 nonce,uint256 deadline)");

    struct Release {
        bytes32 deviceClass;
        uint32 version;
        bytes32 manifestHash;
        uint8 approvalMask; // bit i = role i approved
        uint8 revokeMask; // bit i = role i signed the revocation
        bool approved;
        bool revoked;
    }

    address public immutable admin;
    bool public rolesLocked;
    bytes32[3] public roleKeyHash;

    uint256 public releaseCount;
    mapping(uint256 => Release) internal _releases;
    mapping(bytes32 => uint32) public lastApprovedVersion;
    /// deviceClass => version => releaseId + 1 (0 = none approved)
    mapping(bytes32 => mapping(uint32 => uint256)) internal _approvedId;

    error NotAdmin();
    error RolesLocked();
    error RolesNotLocked();
    error InvalidRole();
    error RoleKeyAlreadySet();
    error DuplicateRoleKey();
    error UnknownRelease();
    error InvalidVersion();
    error VersionRollback(uint32 lastApproved, uint32 proposed);
    error RoleAlreadySigned(uint8 role);
    error ReleaseIsRevoked();
    error AlreadyApproved();
    error NoQuorum(uint8 approvals);

    event RoleKeyRegistered(uint8 indexed role, bytes32 keyHash);
    event RolesLockedEvent();
    event ReleaseProposed(uint256 indexed releaseId, bytes32 indexed deviceClass, uint32 version, bytes32 manifestHash);
    event ReleaseApprovalAdded(uint256 indexed releaseId, uint8 indexed role);
    event ReleaseApproved(uint256 indexed releaseId, bytes32 indexed deviceClass, uint32 version);
    event ReleaseRevocationAdded(uint256 indexed releaseId, uint8 indexed role);
    event ReleaseRevoked(uint256 indexed releaseId);

    constructor() {
        admin = msg.sender;
    }

    // ----- one-time role setup (proof of possession required) -----

    function registerRoleKey(uint8 role, bytes calldata pubkey, bytes calldata popSig) external {
        if (msg.sender != admin) revert NotAdmin();
        if (rolesLocked) revert RolesLocked();
        if (role > OPERATOR) revert InvalidRole();
        if (roleKeyHash[role] != bytes32(0)) revert RoleKeyAlreadySet();
        bytes32 keyHash = keccak256(pubkey);
        for (uint8 r = 0; r <= OPERATOR; r++) {
            if (roleKeyHash[r] == keyHash) revert DuplicateRoleKey();
        }
        _verifyPQ(pubkey, keyHash, abi.encode(DOMAIN, block.chainid, address(this), REGISTER_ROLE_KEY_TYPEHASH, role, keyHash), popSig);
        roleKeyHash[role] = keyHash;
        emit RoleKeyRegistered(role, keyHash);
    }

    function lockRoles() external {
        if (msg.sender != admin) revert NotAdmin();
        if (rolesLocked) revert RolesLocked();
        for (uint8 r = 0; r <= OPERATOR; r++) {
            if (roleKeyHash[r] == bytes32(0)) revert InvalidRole();
        }
        rolesLocked = true;
        emit RolesLockedEvent();
    }

    // ----- releases -----

    function proposeRelease(bytes32 deviceClass, uint32 version, bytes32 manifestHash) external returns (uint256 releaseId) {
        if (version == 0) revert InvalidVersion();
        uint32 last = lastApprovedVersion[deviceClass];
        if (version <= last) revert VersionRollback(last, version);
        releaseId = releaseCount++;
        _releases[releaseId] = Release(deviceClass, version, manifestHash, 0, 0, false, false);
        emit ReleaseProposed(releaseId, deviceClass, version, manifestHash);
    }

    function approveRelease(
        uint256 releaseId,
        uint8 role,
        bytes calldata pubkey,
        uint256 nonce,
        uint256 deadline,
        bytes calldata sig
    ) external {
        if (!rolesLocked) revert RolesNotLocked();
        if (releaseId >= releaseCount) revert UnknownRelease();
        if (role > OPERATOR) revert InvalidRole();
        Release storage r = _releases[releaseId];
        if (r.revoked) revert ReleaseIsRevoked();
        uint8 bit = uint8(1 << role);
        if (r.approvalMask & bit != 0) revert RoleAlreadySigned(role);
        _checkDeadline(deadline);
        bytes32 keyHash = roleKeyHash[role];
        _useNonce(keyHash, nonce);
        _verifyPQ(
            pubkey,
            keyHash,
            abi.encode(
                DOMAIN, block.chainid, address(this), APPROVE_RELEASE_TYPEHASH,
                releaseId, r.deviceClass, r.version, r.manifestHash, role, nonce, deadline
            ),
            sig
        );
        r.approvalMask |= bit;
        emit ReleaseApprovalAdded(releaseId, role);
    }

    /// @notice Makes a release installable. Needs 2 distinct ML-DSA role approvals; anyone may call.
    function activateRelease(uint256 releaseId) external {
        if (releaseId >= releaseCount) revert UnknownRelease();
        Release storage r = _releases[releaseId];
        if (r.revoked) revert ReleaseIsRevoked();
        if (r.approved) revert AlreadyApproved();
        uint8 n = _popcount(r.approvalMask);
        if (n < 2) revert NoQuorum(n);
        uint32 last = lastApprovedVersion[r.deviceClass];
        if (r.version <= last) revert VersionRollback(last, r.version);
        r.approved = true;
        lastApprovedVersion[r.deviceClass] = r.version;
        _approvedId[r.deviceClass][r.version] = releaseId + 1;
        emit ReleaseApproved(releaseId, r.deviceClass, r.version);
    }

    function revokeRelease(
        uint256 releaseId,
        uint8 role,
        bytes calldata pubkey,
        uint256 nonce,
        uint256 deadline,
        bytes calldata sig
    ) external {
        if (!rolesLocked) revert RolesNotLocked();
        if (releaseId >= releaseCount) revert UnknownRelease();
        if (role > OPERATOR) revert InvalidRole();
        Release storage r = _releases[releaseId];
        if (r.revoked) revert ReleaseIsRevoked();
        uint8 bit = uint8(1 << role);
        if (r.revokeMask & bit != 0) revert RoleAlreadySigned(role);
        _checkDeadline(deadline);
        bytes32 keyHash = roleKeyHash[role];
        _useNonce(keyHash, nonce);
        _verifyPQ(
            pubkey,
            keyHash,
            abi.encode(DOMAIN, block.chainid, address(this), REVOKE_RELEASE_TYPEHASH, releaseId, role, nonce, deadline),
            sig
        );
        r.revokeMask |= bit;
        emit ReleaseRevocationAdded(releaseId, role);
        if (_popcount(r.revokeMask) >= 2) {
            r.revoked = true;
            emit ReleaseRevoked(releaseId);
        }
    }

    // ----- views -----

    function isApproved(bytes32 deviceClass, uint32 version) public view returns (bool) {
        uint256 idPlus1 = _approvedId[deviceClass][version];
        if (idPlus1 == 0) return false;
        Release storage r = _releases[idPlus1 - 1];
        return r.approved && !r.revoked;
    }

    /// @notice Manifest hash of the approved, non-revoked release (deviceClass, version), or 0.
    ///         Machines attest to exactly this hash (hash of the software they actually run).
    function approvedManifest(bytes32 deviceClass, uint32 version) external view returns (bytes32) {
        uint256 idPlus1 = _approvedId[deviceClass][version];
        if (idPlus1 == 0) return bytes32(0);
        Release storage r = _releases[idPlus1 - 1];
        return (r.approved && !r.revoked) ? r.manifestHash : bytes32(0);
    }

    function getRelease(uint256 releaseId) external view returns (Release memory) {
        if (releaseId >= releaseCount) revert UnknownRelease();
        return _releases[releaseId];
    }

    function _popcount(uint8 m) internal pure returns (uint8 c) {
        while (m != 0) {
            c += m & 1;
            m >>= 1;
        }
    }
}
