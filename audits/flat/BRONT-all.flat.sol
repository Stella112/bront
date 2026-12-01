// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

// src/interfaces/IERC20.sol

/// Minimal ERC-20 interface (EIP-20: https://eips.ethereum.org/EIPS/eip-20).
interface IERC20 {
    function transfer(address to, uint256 amount) external returns (bool);
    function transferFrom(address from, address to, uint256 amount) external returns (bool);
    function balanceOf(address account) external view returns (uint256);
}

// src/PQAuth.sol

/// @title PQAuth — post-quantum authorisation base for BRONT
/// @notice Every sensitive BRONT action carries its own ML-DSA-87 signature, checked here with
///         QoreChain's pqcVerify precompile. The EVM transaction itself is classically signed
///         (the relayer's key); it can never forge an action because the action's ML-DSA
///         signature is verified on-chain.
/// @dev Precompile interface (docs.qorechain.io/developer-guide/evm-precompiles):
///        pqcVerify(bytes pubkey, bytes signature, bytes message) returns (bool)   at 0x…0a01
///      Docs warn that an inactive precompile returns success with EMPTY data, so the return
///      length is checked. Verified live on Diana in Phase 0 (spikes S2/S4, DEPLOYMENTS.md).
///      Message format (shared with packages/pq, proven byte-identical in spike S8):
///        abi.encode("BRONT", block.chainid, address(this), TYPEHASH, ...params[, nonce, deadline])
abstract contract PQAuth {
    /// 0x0000000000000000000000000000000000000A01 (written this way: a mixed-case literal fails the checksum rule)
    address internal constant PQC_VERIFY = address(uint160(0x0A01));
    string internal constant DOMAIN = "BRONT";

    /// signer key hash => nonce => used
    mapping(bytes32 => mapping(uint256 => bool)) public nonceUsed;

    error WrongKeyHash();
    error InvalidPQSignature();
    error PrecompileUnavailable();
    error NonceUsed(bytes32 signerKeyHash, uint256 nonce);
    error Expired(uint256 deadline);

    /// @dev Reverts unless keccak256(pubkey) == expectedHash and the ML-DSA-87 signature is valid.
    function _verifyPQ(bytes calldata pubkey, bytes32 expectedHash, bytes memory message, bytes calldata sig)
        internal
        view
    {
        if (keccak256(pubkey) != expectedHash) revert WrongKeyHash();
        (bool ok, bytes memory ret) =
            PQC_VERIFY.staticcall(abi.encodeWithSignature("pqcVerify(bytes,bytes,bytes)", pubkey, sig, message));
        if (!ok || ret.length < 32) revert PrecompileUnavailable();
        if (!abi.decode(ret, (bool))) revert InvalidPQSignature();
    }

    /// @dev Single-use nonce per signer key. Call before _verifyPQ (cheap checks first).
    function _useNonce(bytes32 signerKeyHash, uint256 nonce) internal {
        if (nonceUsed[signerKeyHash][nonce]) revert NonceUsed(signerKeyHash, nonce);
        nonceUsed[signerKeyHash][nonce] = true;
    }

    /// @dev Deadlines are block timestamps.
    function _checkDeadline(uint256 deadline) internal view {
        if (block.timestamp > deadline) revert Expired(deadline);
    }
}

// src/ClassicalMachineWallet.sol

/// @title ClassicalMachineWallet — DELIBERATELY WEAK CONTROL. DO NOT USE.
/// @notice The "classical" way to give a machine a wallet: whoever holds the owner's classical (secp256k1)
///         key can move the funds. It exists only so the BRONT demo can show, side by side on testnet, that a
///         stolen classical key drains this wallet while BRONT's MachineWallet refuses the same key
///         (no ML-DSA-87 signature, no approved payee, no quorum). Not part of BRONT's security model.
contract ClassicalMachineWallet {
    IERC20 public immutable token;
    address public immutable owner;

    error NotOwner();
    error TokenTransferFailed();

    event Withdrawn(address indexed to, uint256 amount);

    constructor(IERC20 token_, address owner_) {
        token = token_;
        owner = owner_;
    }

    /// Trusts msg.sender only — the classical key IS the authority.
    function withdraw(address to, uint256 amount) external {
        if (msg.sender != owner) revert NotOwner();
        (bool ok, bytes memory ret) = address(token).call(abi.encodeCall(IERC20.transfer, (to, amount)));
        if (!ok || (ret.length != 0 && !abi.decode(ret, (bool)))) revert TokenTransferFailed();
        emit Withdrawn(to, amount);
    }
}

// src/ReleaseRegistry.sol

/// @title ReleaseRegistry — firmware releases approved by 2-of-3 ML-DSA-87 roles
/// @notice A release (device class, version, manifest hash) is approved only after two DISTINCT roles
///         (maker, auditor, operator) sign it with ML-DSA-87. Versions per device class only go up.
///         A revocation also needs 2-of-3; once revoked, a release is never approved again.
///         v3 (change order 9.1): a RECALL also needs 2-of-3 (same reason + severity). Severity 2 stops payments
///         for every machine on that release and raises the class's recall floor: machines recover only by
///         attesting a strictly newer approved release. A recalled release can never be approved again.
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
    bytes32 public constant RECALL_RELEASE_TYPEHASH = keccak256(
        "RecallRelease(uint256 releaseId,bytes32 reasonHash,uint8 severity,uint8 role,uint256 nonce,uint256 deadline)"
    );
    uint8 public constant SEVERITY_ADVISORY = 1;
    uint8 public constant SEVERITY_STOP_PAYMENTS = 2;

    struct Release {
        bytes32 deviceClass;
        uint32 version;
        bytes32 manifestHash;
        uint8 approvalMask; // bit i = role i approved
        uint8 revokeMask; // bit i = role i signed the revocation
        bool approved;
        bool revoked;
        uint8 recallMask; // bit i = role i signed the recall
        bool recalled;
        uint8 recallSeverity;
        bytes32 recallReason;
        uint64 recalledAt;
    }

    address public immutable admin;
    bool public rolesLocked;
    bytes32[3] public roleKeyHash;

    uint256 public releaseCount;
    mapping(uint256 => Release) internal _releases;
    mapping(bytes32 => uint32) public lastApprovedVersion;
    /// deviceClass => version => releaseId + 1 (0 = none approved)
    mapping(bytes32 => mapping(uint32 => uint256)) internal _approvedId;
    /// deviceClass => highest version recalled with severity 2 (attestations must be strictly above it)
    mapping(bytes32 => uint32) public recallFloor;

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
    error RecalledForever();
    error RecallMismatch();
    error InvalidSeverity();
    error NotApproved();

    event RoleKeyRegistered(uint8 indexed role, bytes32 keyHash);
    event RolesLockedEvent();
    event ReleaseProposed(uint256 indexed releaseId, bytes32 indexed deviceClass, uint32 version, bytes32 manifestHash);
    event ReleaseApprovalAdded(uint256 indexed releaseId, uint8 indexed role);
    event ReleaseApproved(uint256 indexed releaseId, bytes32 indexed deviceClass, uint32 version);
    event ReleaseRevocationAdded(uint256 indexed releaseId, uint8 indexed role);
    event ReleaseRevoked(uint256 indexed releaseId);
    event ReleaseRecallVote(uint256 indexed releaseId, uint8 indexed role, bytes32 reasonHash, uint8 severity);
    event ReleaseRecalled(uint256 indexed releaseId, bytes32 reasonHash, uint8 severity);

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
        _releases[releaseId] = Release(deviceClass, version, manifestHash, 0, 0, false, false, 0, false, 0, bytes32(0), 0);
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
        if (r.recalled) revert RecalledForever();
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
        if (r.recalled) revert RecalledForever();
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

    // ----- recall (change order 9.1) -----

    /// @notice Recall an APPROVED release. Needs 2 distinct roles signing the SAME reason and severity.
    ///         Severity 2 (stop payments) blocks every machine on this release at pay time and raises the
    ///         class's recall floor. A recalled release can never be approved again.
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
        if (!rolesLocked) revert RolesNotLocked();
        if (releaseId >= releaseCount) revert UnknownRelease();
        if (role > OPERATOR) revert InvalidRole();
        if (severity != SEVERITY_ADVISORY && severity != SEVERITY_STOP_PAYMENTS) revert InvalidSeverity();
        Release storage r = _releases[releaseId];
        if (!r.approved) revert NotApproved();
        if (r.recalled) revert RecalledForever();
        uint8 bit = uint8(1 << role);
        if (r.recallMask & bit != 0) revert RoleAlreadySigned(role);
        if (r.recallMask != 0 && (r.recallReason != reasonHash || r.recallSeverity != severity)) revert RecallMismatch();
        _checkDeadline(deadline);
        bytes32 keyHash = roleKeyHash[role];
        _useNonce(keyHash, nonce);
        _verifyPQ(
            pubkey,
            keyHash,
            abi.encode(DOMAIN, block.chainid, address(this), RECALL_RELEASE_TYPEHASH, releaseId, reasonHash, severity, role, nonce, deadline),
            sig
        );
        r.recallMask |= bit;
        r.recallReason = reasonHash;
        r.recallSeverity = severity;
        emit ReleaseRecallVote(releaseId, role, reasonHash, severity);
        if (_popcount(r.recallMask) >= 2) {
            r.recalled = true;
            r.recalledAt = uint64(block.timestamp);
            if (severity == SEVERITY_STOP_PAYMENTS && r.version > recallFloor[r.deviceClass]) recallFloor[r.deviceClass] = r.version;
            emit ReleaseRecalled(releaseId, reasonHash, severity);
        }
    }

    /// @notice releaseId of the approved release (deviceClass, version), if any.
    function approvedReleaseId(bytes32 deviceClass, uint32 version) external view returns (bool found, uint256 releaseId) {
        uint256 idPlus1 = _approvedId[deviceClass][version];
        if (idPlus1 == 0) return (false, 0);
        return (true, idPlus1 - 1);
    }

    /// @notice true when the release is recalled with severity 2 (stop payments).
    function isBlockedByRecall(uint256 releaseId) public view returns (bool) {
        if (releaseId >= releaseCount) return false;
        Release storage r = _releases[releaseId];
        return r.recalled && r.recallSeverity == SEVERITY_STOP_PAYMENTS;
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

// src/FleetRegistry.sol

/// @title FleetRegistry — machines registered by a maker ML-DSA-87 credential, revocable by the operator
/// @notice v3 (change orders 9.2 / 9.3): each machine is a Consumer or a Provider (with a service category,
///         e.g. COMPUTE); the maker signs kind + category into the credential. A machine can bind an
///         ML-KEM-1024 public key (for sealed fixes) with its own ML-DSA-87 signature.
/// @dev registerMachine takes the full machine public key (not only its hash) because the machine's proof of
///      possession cannot be verified without it. Only the hash is stored.
contract FleetRegistry is PQAuth {
    uint8 public constant KIND_CONSUMER = 0;
    uint8 public constant KIND_PROVIDER = 1;
    uint256 public constant KEM_PUBKEY_LENGTH = 1568; // ML-KEM-1024 encapsulation key (FIPS 203)

    bytes32 public constant REGISTER_MACHINE_TYPEHASH = keccak256(
        "RegisterMachine(bytes32 machineId,bytes32 deviceClass,bytes32 machineKeyHash,uint8 kind,bytes32 serviceCategory,uint256 nonce,uint256 deadline)"
    );
    bytes32 public constant MACHINE_POP_TYPEHASH = keccak256("MachinePoP(bytes32 machineId,bytes32 machineKeyHash)");
    bytes32 public constant REVOKE_MACHINE_TYPEHASH =
        keccak256("RevokeMachine(bytes32 machineId,uint256 nonce,uint256 deadline)");
    bytes32 public constant BIND_KEM_KEY_TYPEHASH =
        keccak256("BindKemKey(bytes32 machineId,bytes32 kemKeyHash,uint256 nonce,uint256 deadline)");

    struct Machine {
        bytes32 deviceClass;
        bytes32 machineKeyHash;
        bytes32 makerKeyHash; // maker credential the machine was registered under
        bool registered;
        bool revoked;
        uint8 kind; // KIND_CONSUMER | KIND_PROVIDER
        bytes32 serviceCategory; // providers only, e.g. keccak256("COMPUTE")
        bytes32 kemKeyHash; // keccak256 of the bound ML-KEM-1024 public key (0 = none)
    }

    ReleaseRegistry public immutable releases;
    mapping(bytes32 => Machine) internal _machines;
    uint256 public machineCount;

    error InvalidMachineId();
    error AlreadyRegistered();
    error UnknownMachine();
    error MachineRevoked();
    error RolesNotLocked();
    error InvalidKind();
    error InvalidKemKey();

    event MachineRegistered(bytes32 indexed machineId, bytes32 indexed deviceClass, bytes32 machineKeyHash, uint8 kind, bytes32 serviceCategory);
    event MachineRevokedEvent(bytes32 indexed machineId);
    /// full key emitted so fix publishers can read the recipient list from chain
    event KemKeyBound(bytes32 indexed machineId, bytes32 kemKeyHash, bytes kemPubkey);

    constructor(ReleaseRegistry releases_) {
        releases = releases_;
    }

    function registerMachine(
        bytes32 machineId,
        bytes32 deviceClass,
        uint8 kind,
        bytes32 serviceCategory,
        bytes calldata machinePubkey,
        bytes calldata makerPubkey,
        bytes calldata makerSig,
        bytes calldata popSig,
        uint256 nonce,
        uint256 deadline
    ) external {
        if (!releases.rolesLocked()) revert RolesNotLocked();
        if (machineId == bytes32(0)) revert InvalidMachineId();
        if (kind > KIND_PROVIDER || (kind == KIND_PROVIDER && serviceCategory == bytes32(0))) revert InvalidKind();
        if (_machines[machineId].registered) revert AlreadyRegistered();
        _checkDeadline(deadline);
        bytes32 makerHash = releases.roleKeyHash(releases.MAKER());
        _useNonce(makerHash, nonce);
        bytes32 machineKeyHash = keccak256(machinePubkey);
        // 1) maker credential over (machineId, deviceClass, machine key, kind, category)
        _verifyPQ(
            makerPubkey,
            makerHash,
            abi.encode(
                DOMAIN, block.chainid, address(this), REGISTER_MACHINE_TYPEHASH,
                machineId, deviceClass, machineKeyHash, kind, serviceCategory, nonce, deadline
            ),
            makerSig
        );
        // 2) machine proof of possession
        _verifyPQ(
            machinePubkey,
            machineKeyHash,
            abi.encode(DOMAIN, block.chainid, address(this), MACHINE_POP_TYPEHASH, machineId, machineKeyHash),
            popSig
        );
        _machines[machineId] = Machine(deviceClass, machineKeyHash, makerHash, true, false, kind, serviceCategory, bytes32(0));
        machineCount++;
        emit MachineRegistered(machineId, deviceClass, machineKeyHash, kind, serviceCategory);
    }

    function revokeMachine(
        bytes32 machineId,
        bytes calldata operatorPubkey,
        uint256 nonce,
        uint256 deadline,
        bytes calldata sig
    ) external {
        Machine storage m = _machines[machineId];
        if (!m.registered) revert UnknownMachine();
        if (m.revoked) revert MachineRevoked();
        _checkDeadline(deadline);
        bytes32 opHash = releases.roleKeyHash(releases.OPERATOR());
        _useNonce(opHash, nonce);
        _verifyPQ(
            operatorPubkey,
            opHash,
            abi.encode(DOMAIN, block.chainid, address(this), REVOKE_MACHINE_TYPEHASH, machineId, nonce, deadline),
            sig
        );
        m.revoked = true;
        emit MachineRevokedEvent(machineId);
    }

    /// @notice Bind the machine's ML-KEM-1024 public key to its ML-DSA-87 identity (signed by the machine).
    function bindKemKey(
        bytes32 machineId,
        bytes calldata kemPubkey,
        bytes calldata machinePubkey,
        uint256 nonce,
        uint256 deadline,
        bytes calldata sig
    ) external {
        Machine storage m = _machines[machineId];
        if (!m.registered) revert UnknownMachine();
        if (m.revoked) revert MachineRevoked();
        if (kemPubkey.length != KEM_PUBKEY_LENGTH) revert InvalidKemKey();
        _checkDeadline(deadline);
        _useNonce(m.machineKeyHash, nonce);
        bytes32 kemHash = keccak256(kemPubkey);
        _verifyPQ(
            machinePubkey,
            m.machineKeyHash,
            abi.encode(DOMAIN, block.chainid, address(this), BIND_KEM_KEY_TYPEHASH, machineId, kemHash, nonce, deadline),
            sig
        );
        m.kemKeyHash = kemHash;
        emit KemKeyBound(machineId, kemHash, kemPubkey);
    }

    function getMachine(bytes32 machineId) external view returns (Machine memory) {
        return _machines[machineId];
    }

    function isRevoked(bytes32 machineId) external view returns (bool) {
        return _machines[machineId].revoked;
    }

    /// @notice Registered under the CURRENT maker key. (Maker key rotation is out of scope; today the maker key is
    ///         fixed once roles are locked, so this equals "registered".)
    function hasActiveCredential(bytes32 machineId) public view returns (bool) {
        Machine storage m = _machines[machineId];
        return m.registered && m.makerKeyHash == releases.roleKeyHash(releases.MAKER());
    }
}

// src/Attestation.sol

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

// src/FixChannel.sol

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

// src/MachineWallet.sol

/// @title MachineWallet — the Trust Gate, two-sided (v3)
/// @notice A machine pays ANOTHER MACHINE (a provider) only if, right now:
///         the payer has (1) an active maker credential, (2) fresh attestation, (3) approved firmware it actually
///         runs, (4) a policy allowing the category and (5) no revocation; (6) its release is not recalled; and the
///         PROVIDER is itself a registered provider of that category, active, freshly attested on an approved,
///         non-recalled release. The money goes into escrow and is released only by the provider's ML-DSA-87
///         delivery receipt, or reclaimed by the payer after RECEIPT_WINDOW blocks. Daily cap counts escrow.
///         Token: fUSD on Diana (0x97143B771D34ddb9130b807b135Ae675A5a963CA, 6 decimals; DEPLOYMENTS.md).
contract MachineWallet is PQAuth {
    bytes32 public constant SET_POLICY_TYPEHASH = keccak256(
        "SetPolicy(bytes32 machineId,uint256 dailyCap,bytes32[] categories,uint256 nonce,uint256 deadline)"
    );
    /// The payer signs the firmware it is RUNNING (must equal what it attested), the provider and the category.
    bytes32 public constant PAY_SERVICE_TYPEHASH = keccak256(
        "PayService(bytes32 machineId,bytes32 providerId,bytes32 category,uint32 version,bytes32 manifestHash,uint256 amount,uint256 nonce,uint256 deadline)"
    );
    bytes32 public constant CONFIRM_DELIVERY_TYPEHASH = keccak256(
        "ConfirmDelivery(bytes32 paymentId,uint256 units,bytes32 resultHash,uint256 nonce,uint256 deadline)"
    );
    bytes32 public constant RECLAIM_TYPEHASH = keccak256("Reclaim(bytes32 paymentId,uint256 nonce,uint256 deadline)");
    bytes32 public constant WITHDRAW_TYPEHASH =
        keccak256("Withdraw(bytes32 machineId,address to,uint256 amount,uint256 nonce,uint256 deadline)");

    // ProviderNotTrusted reason codes
    uint8 public constant PROVIDER_NOT_A_PROVIDER = 1;
    uint8 public constant PROVIDER_NO_CREDENTIAL = 2;
    uint8 public constant PROVIDER_REVOKED = 3;
    uint8 public constant PROVIDER_STALE = 4;
    uint8 public constant PROVIDER_FIRMWARE = 5; // not approved, or recalled
    uint8 public constant PROVIDER_WRONG_CATEGORY = 6;

    uint8 public constant ESCROWED = 1;
    uint8 public constant RELEASED = 2;
    uint8 public constant RECLAIMED = 3;

    struct Policy {
        uint256 dailyCap;
        uint64 epoch; // bumps on every setPolicy so old categories drop out
        bool set;
    }

    struct Payment {
        bytes32 payer;
        bytes32 provider;
        bytes32 category;
        uint256 amount;
        uint64 createdBlock;
        uint8 status; // ESCROWED | RELEASED | RECLAIMED
        uint256 units;
        bytes32 resultHash;
    }

    IERC20 public immutable token;
    ReleaseRegistry public immutable releases;
    FleetRegistry public immutable fleet;
    Attestation public immutable attestation;
    uint256 public immutable freshness; // seconds an attestation stays fresh
    uint64 public immutable receiptWindow; // blocks a provider has to confirm delivery

    mapping(bytes32 => uint256) public balanceOf; // machineId => fUSD held for it (providers earn into it)
    mapping(bytes32 => Policy) public policies;
    mapping(bytes32 => mapping(bytes32 => uint64)) internal _categoryEpoch; // machineId => category => epoch
    mapping(bytes32 => mapping(uint256 => uint256)) public spentOnDay; // machineId => day => amount (incl. escrow)
    mapping(bytes32 => Payment) internal _payments;

    // the payer's checks, one error each
    error NoMakerCredential();
    error MachineRevoked();
    error AttestationStale(uint64 lastFreshAt);
    error FirmwareNotApproved(uint32 version);
    error FirmwareMismatch(uint32 runningVersion, uint32 attestedVersion);
    error ReleaseRecalled();
    error NoPolicy();
    error CategoryNotAllowed(bytes32 category);
    // the other side
    error ProviderNotTrusted(uint8 reason);
    // money + escrow
    error OverDailyCap(uint256 spentToday, uint256 amount, uint256 dailyCap);
    error InsufficientBalance(uint256 balance, uint256 amount);
    error UnknownMachine();
    error ZeroAmount();
    error TokenTransferFailed();
    error PaymentExists();
    error UnknownPayment();
    error PaymentNotEscrowed(uint8 status);
    error ReceiptWindowOpen(uint64 openUntilBlock);

    event Deposited(bytes32 indexed machineId, address indexed from, uint256 amount);
    event PolicySet(bytes32 indexed machineId, uint256 dailyCap, bytes32[] categories);
    event PaymentEscrowed(bytes32 indexed paymentId, bytes32 indexed payer, bytes32 indexed provider, bytes32 category, uint256 amount, uint256 spentToday);
    event DeliveryConfirmed(bytes32 indexed paymentId, bytes32 indexed provider, uint256 units, bytes32 resultHash);
    event PaymentReclaimed(bytes32 indexed paymentId, bytes32 indexed payer, uint256 amount);
    event Withdrawn(bytes32 indexed machineId, address indexed to, uint256 amount);

    constructor(
        IERC20 token_,
        ReleaseRegistry releases_,
        FleetRegistry fleet_,
        Attestation attestation_,
        uint256 freshness_,
        uint64 receiptWindow_
    ) {
        token = token_;
        releases = releases_;
        fleet = fleet_;
        attestation = attestation_;
        freshness = freshness_;
        receiptWindow = receiptWindow_;
    }

    /// @notice Fund a machine. Approve this contract for the EXACT amount first.
    function deposit(bytes32 machineId, uint256 amount) external {
        if (!fleet.getMachine(machineId).registered) revert UnknownMachine();
        if (amount == 0) revert ZeroAmount();
        balanceOf[machineId] += amount;
        _call(abi.encodeCall(IERC20.transferFrom, (msg.sender, address(this), amount)));
        emit Deposited(machineId, msg.sender, amount);
    }

    function setPolicy(
        bytes32 machineId,
        uint256 dailyCap,
        bytes32[] calldata categories,
        bytes calldata operatorPubkey,
        uint256 nonce,
        uint256 deadline,
        bytes calldata sig
    ) external {
        if (!fleet.getMachine(machineId).registered) revert UnknownMachine();
        _checkDeadline(deadline);
        bytes32 opHash = releases.roleKeyHash(releases.OPERATOR());
        _useNonce(opHash, nonce);
        _verifyPQ(
            operatorPubkey,
            opHash,
            abi.encode(DOMAIN, block.chainid, address(this), SET_POLICY_TYPEHASH, machineId, dailyCap, categories, nonce, deadline),
            sig
        );
        Policy storage p = policies[machineId];
        p.dailyCap = dailyCap;
        p.epoch += 1;
        p.set = true;
        for (uint256 i = 0; i < categories.length; i++) {
            _categoryEpoch[machineId][categories[i]] = p.epoch;
        }
        emit PolicySet(machineId, dailyCap, categories);
    }

    /// @notice 0 when `providerId` is a trusted provider of `category` right now, else a ProviderNotTrusted reason.
    function providerTrust(bytes32 providerId, bytes32 category) public view returns (uint8) {
        FleetRegistry.Machine memory pm = fleet.getMachine(providerId);
        if (!pm.registered || pm.kind != 1) return PROVIDER_NOT_A_PROVIDER;
        if (!fleet.hasActiveCredential(providerId)) return PROVIDER_NO_CREDENTIAL;
        if (pm.revoked) return PROVIDER_REVOKED;
        uint64 fresh = attestation.lastFreshAt(providerId);
        if (fresh == 0 || uint256(fresh) + freshness < block.timestamp) return PROVIDER_STALE;
        uint32 fw = attestation.firmwareVersion(providerId);
        if (releases.approvedManifest(pm.deviceClass, fw) != attestation.firmwareManifest(providerId)) return PROVIDER_FIRMWARE;
        if (releases.isBlockedByRecall(attestation.lastReleaseId(providerId))) return PROVIDER_FIRMWARE;
        if (pm.serviceCategory != category) return PROVIDER_WRONG_CATEGORY;
        return 0;
    }

    function _checkPayer(bytes32 machineId, uint32 version, bytes32 manifestHash) internal view returns (FleetRegistry.Machine memory m) {
        m = fleet.getMachine(machineId);
        // (1) active maker credential
        if (!fleet.hasActiveCredential(machineId)) revert NoMakerCredential();
        // (5) no revocation
        if (m.revoked) revert MachineRevoked();
        // (2) fresh attestation
        uint64 fresh = attestation.lastFreshAt(machineId);
        if (fresh == 0 || uint256(fresh) + freshness < block.timestamp) revert AttestationStale(fresh);
        // (3) approved firmware: the attested release is still approved, and the machine runs exactly it
        uint32 fw = attestation.firmwareVersion(machineId);
        bytes32 attestedManifest = attestation.firmwareManifest(machineId);
        if (releases.approvedManifest(m.deviceClass, fw) != attestedManifest) revert FirmwareNotApproved(fw);
        if (version != fw || manifestHash != attestedManifest) revert FirmwareMismatch(version, fw);
        // (6) recall: a fresh attestation does not save a recalled release
        if (releases.isBlockedByRecall(attestation.lastReleaseId(machineId))) revert ReleaseRecalled();
    }

    function payService(
        bytes32 machineId,
        bytes32 providerId,
        bytes32 category,
        uint32 version,
        bytes32 manifestHash,
        uint256 amount,
        uint256 nonce,
        uint256 deadline,
        bytes calldata machinePubkey,
        bytes calldata sig
    ) external returns (bytes32 paymentId) {
        FleetRegistry.Machine memory m = _checkPayer(machineId, version, manifestHash);
        // (4) valid spending policy for this category
        Policy storage p = policies[machineId];
        if (!p.set) revert NoPolicy();
        if (_categoryEpoch[machineId][category] != p.epoch) revert CategoryNotAllowed(category);
        // the other side must be trusted too
        uint8 why = providerTrust(providerId, category);
        if (why != 0) revert ProviderNotTrusted(why);
        if (amount == 0) revert ZeroAmount();
        uint256 day = block.timestamp / 1 days;
        uint256 spent = spentOnDay[machineId][day];
        if (spent + amount > p.dailyCap) revert OverDailyCap(spent, amount, p.dailyCap);
        if (balanceOf[machineId] < amount) revert InsufficientBalance(balanceOf[machineId], amount);
        // the payer's own ML-DSA-87 signature over this exact payment
        _checkDeadline(deadline);
        _useNonce(m.machineKeyHash, nonce);
        _verifyPQ(
            machinePubkey,
            m.machineKeyHash,
            abi.encode(
                DOMAIN, block.chainid, address(this), PAY_SERVICE_TYPEHASH,
                machineId, providerId, category, version, manifestHash, amount, nonce, deadline
            ),
            sig
        );
        paymentId = keccak256(abi.encode(machineId, providerId, nonce));
        if (_payments[paymentId].status != 0) revert PaymentExists();
        _payments[paymentId] = Payment(machineId, providerId, category, amount, uint64(block.number), ESCROWED, 0, bytes32(0));
        spentOnDay[machineId][day] = spent + amount;
        balanceOf[machineId] -= amount;
        emit PaymentEscrowed(paymentId, machineId, providerId, category, amount, spent + amount);
    }

    /// @notice The provider's ML-DSA-87 delivery receipt releases the escrow into the provider's balance.
    function confirmDelivery(
        bytes32 paymentId,
        uint256 units,
        bytes32 resultHash,
        uint256 nonce,
        uint256 deadline,
        bytes calldata providerPubkey,
        bytes calldata sig
    ) external {
        Payment storage pay = _payments[paymentId];
        if (pay.status == 0) revert UnknownPayment();
        if (pay.status != ESCROWED) revert PaymentNotEscrowed(pay.status);
        FleetRegistry.Machine memory pm = fleet.getMachine(pay.provider);
        _checkDeadline(deadline);
        _useNonce(pm.machineKeyHash, nonce);
        _verifyPQ(
            providerPubkey,
            pm.machineKeyHash,
            abi.encode(DOMAIN, block.chainid, address(this), CONFIRM_DELIVERY_TYPEHASH, paymentId, units, resultHash, nonce, deadline),
            sig
        );
        pay.status = RELEASED;
        pay.units = units;
        pay.resultHash = resultHash;
        balanceOf[pay.provider] += pay.amount;
        emit DeliveryConfirmed(paymentId, pay.provider, units, resultHash);
    }

    /// @notice No receipt within the window: the payer takes its money back (signed by the payer machine).
    function reclaim(
        bytes32 paymentId,
        uint256 nonce,
        uint256 deadline,
        bytes calldata machinePubkey,
        bytes calldata sig
    ) external {
        Payment storage pay = _payments[paymentId];
        if (pay.status == 0) revert UnknownPayment();
        if (pay.status != ESCROWED) revert PaymentNotEscrowed(pay.status);
        uint64 openUntil = pay.createdBlock + receiptWindow;
        if (block.number <= openUntil) revert ReceiptWindowOpen(openUntil);
        FleetRegistry.Machine memory m = fleet.getMachine(pay.payer);
        _checkDeadline(deadline);
        _useNonce(m.machineKeyHash, nonce);
        _verifyPQ(
            machinePubkey,
            m.machineKeyHash,
            abi.encode(DOMAIN, block.chainid, address(this), RECLAIM_TYPEHASH, paymentId, nonce, deadline),
            sig
        );
        pay.status = RECLAIMED;
        balanceOf[pay.payer] += pay.amount;
        emit PaymentReclaimed(paymentId, pay.payer, pay.amount);
    }

    /// @notice A machine (typically a provider cashing out earnings) moves its balance to an address.
    ///         Signed by the machine's own ML-DSA-87 key; a revoked machine's balance is frozen.
    function withdraw(
        bytes32 machineId,
        address to,
        uint256 amount,
        uint256 nonce,
        uint256 deadline,
        bytes calldata machinePubkey,
        bytes calldata sig
    ) external {
        FleetRegistry.Machine memory m = fleet.getMachine(machineId);
        if (!m.registered) revert UnknownMachine();
        if (m.revoked) revert MachineRevoked();
        if (amount == 0) revert ZeroAmount();
        if (balanceOf[machineId] < amount) revert InsufficientBalance(balanceOf[machineId], amount);
        _checkDeadline(deadline);
        _useNonce(m.machineKeyHash, nonce);
        _verifyPQ(
            machinePubkey,
            m.machineKeyHash,
            abi.encode(DOMAIN, block.chainid, address(this), WITHDRAW_TYPEHASH, machineId, to, amount, nonce, deadline),
            sig
        );
        balanceOf[machineId] -= amount;
        _call(abi.encodeCall(IERC20.transfer, (to, amount)));
        emit Withdrawn(machineId, to, amount);
    }

    function getPayment(bytes32 paymentId) external view returns (Payment memory) {
        return _payments[paymentId];
    }

    function isCategoryAllowed(bytes32 machineId, bytes32 category) external view returns (bool) {
        Policy storage p = policies[machineId];
        return p.set && _categoryEpoch[machineId][category] == p.epoch;
    }

    /// @dev ERC-20 call that accepts tokens returning nothing or true.
    function _call(bytes memory data) internal {
        (bool ok, bytes memory ret) = address(token).call(data);
        if (!ok || (ret.length != 0 && !abi.decode(ret, (bool)))) revert TokenTransferFailed();
    }
}

// src/_All.sol
