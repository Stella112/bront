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

// src/ReleaseRegistry.sol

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

// src/FleetRegistry.sol

/// @title FleetRegistry — machines registered by a maker ML-DSA-87 credential, revocable by the operator
/// @dev Change from build prompt §4: registerMachine takes the full machine public key (not only its hash)
///      because the machine's proof of possession cannot be verified without it. Only the hash is stored.
contract FleetRegistry is PQAuth {
    bytes32 public constant REGISTER_MACHINE_TYPEHASH = keccak256(
        "RegisterMachine(bytes32 machineId,bytes32 deviceClass,bytes32 machineKeyHash,uint256 nonce,uint256 deadline)"
    );
    bytes32 public constant MACHINE_POP_TYPEHASH = keccak256("MachinePoP(bytes32 machineId,bytes32 machineKeyHash)");
    bytes32 public constant REVOKE_MACHINE_TYPEHASH =
        keccak256("RevokeMachine(bytes32 machineId,uint256 nonce,uint256 deadline)");

    struct Machine {
        bytes32 deviceClass;
        bytes32 machineKeyHash;
        bytes32 makerKeyHash; // maker credential the machine was registered under
        bool registered;
        bool revoked;
    }

    ReleaseRegistry public immutable releases;
    mapping(bytes32 => Machine) internal _machines;
    uint256 public machineCount;

    error InvalidMachineId();
    error AlreadyRegistered();
    error UnknownMachine();
    error MachineRevoked();
    error RolesNotLocked();

    event MachineRegistered(bytes32 indexed machineId, bytes32 indexed deviceClass, bytes32 machineKeyHash);
    event MachineRevokedEvent(bytes32 indexed machineId);

    constructor(ReleaseRegistry releases_) {
        releases = releases_;
    }

    function registerMachine(
        bytes32 machineId,
        bytes32 deviceClass,
        bytes calldata machinePubkey,
        bytes calldata makerPubkey,
        bytes calldata makerSig,
        bytes calldata popSig,
        uint256 nonce,
        uint256 deadline
    ) external {
        if (!releases.rolesLocked()) revert RolesNotLocked();
        if (machineId == bytes32(0)) revert InvalidMachineId();
        if (_machines[machineId].registered) revert AlreadyRegistered();
        _checkDeadline(deadline);
        bytes32 makerHash = releases.roleKeyHash(releases.MAKER());
        _useNonce(makerHash, nonce);
        bytes32 machineKeyHash = keccak256(machinePubkey);
        // 1) maker credential over (machineId, deviceClass, machine key)
        _verifyPQ(
            makerPubkey,
            makerHash,
            abi.encode(
                DOMAIN, block.chainid, address(this), REGISTER_MACHINE_TYPEHASH,
                machineId, deviceClass, machineKeyHash, nonce, deadline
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
        _machines[machineId] = Machine(deviceClass, machineKeyHash, makerHash, true, false);
        machineCount++;
        emit MachineRegistered(machineId, deviceClass, machineKeyHash);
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

    function getMachine(bytes32 machineId) external view returns (Machine memory) {
        return _machines[machineId];
    }

    function isRevoked(bytes32 machineId) external view returns (bool) {
        return _machines[machineId].revoked;
    }

    /// @notice Registered under the CURRENT maker key. (Maker key rotation is a stretch item; today the
    ///         maker key is fixed once roles are locked, so this equals "registered".)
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

    error UnknownMachine();
    error MachineRevoked();
    error UnknownChallenge();
    error ChallengeUsed();
    error ChallengeExpired(uint64 expiresAtBlock);
    error FirmwareNotApproved(uint32 version);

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
        emit Attested(machineId, version, manifestHash, challenge);
    }
}

// src/MachineWallet.sol

/// @title MachineWallet — the Trust Gate: security status decides economic access
/// @notice payService pays an approved payee only if, right now, the machine has
///         (1) an active maker credential, (2) fresh attestation, (3) approved firmware,
///         (4) a valid spending policy and (5) no revocation — then enforces a daily cap.
///         Token: fUSD on Diana (0x97143B771D34ddb9130b807b135Ae675A5a963CA, 6 decimals; DEPLOYMENTS.md).
contract MachineWallet is PQAuth {
    bytes32 public constant SET_POLICY_TYPEHASH = keccak256(
        "SetPolicy(bytes32 machineId,uint256 dailyCap,address[] payees,uint256 nonce,uint256 deadline)"
    );
    /// The machine signs the firmware it is RUNNING (version + manifest hash of its own artifact). It must equal
    /// what it last attested, so a machine that silently switched to unapproved software cannot pay.
    bytes32 public constant PAY_SERVICE_TYPEHASH = keccak256(
        "PayService(bytes32 machineId,uint32 version,bytes32 manifestHash,address payee,uint256 amount,uint256 nonce,uint256 deadline)"
    );

    struct Policy {
        uint256 dailyCap;
        uint64 epoch; // bumps on every setPolicy so old payees drop out
        bool set;
    }

    IERC20 public immutable token;
    ReleaseRegistry public immutable releases;
    FleetRegistry public immutable fleet;
    Attestation public immutable attestation;
    uint256 public immutable freshness; // seconds an attestation stays fresh

    mapping(bytes32 => uint256) public balanceOf; // machineId => token balance held for it
    mapping(bytes32 => Policy) public policies;
    mapping(bytes32 => mapping(address => uint64)) internal _payeeEpoch;
    mapping(bytes32 => mapping(uint256 => uint256)) public spentOnDay; // machineId => day => amount

    // the five checks, one error each
    error NoMakerCredential();
    error MachineRevoked();
    error AttestationStale(uint64 lastFreshAt);
    error FirmwareNotApproved(uint32 version);
    error FirmwareMismatch(uint32 runningVersion, uint32 attestedVersion);
    error NoPolicy();
    // policy details and money
    error PayeeNotApproved(address payee);
    error OverDailyCap(uint256 spentToday, uint256 amount, uint256 dailyCap);
    error InsufficientBalance(uint256 balance, uint256 amount);
    error UnknownMachine();
    error ZeroAmount();
    error TokenTransferFailed();

    event Deposited(bytes32 indexed machineId, address indexed from, uint256 amount);
    event PolicySet(bytes32 indexed machineId, uint256 dailyCap, address[] payees);
    event ServicePaid(bytes32 indexed machineId, address indexed payee, uint256 amount, uint256 spentToday);

    constructor(IERC20 token_, ReleaseRegistry releases_, FleetRegistry fleet_, Attestation attestation_, uint256 freshness_) {
        token = token_;
        releases = releases_;
        fleet = fleet_;
        attestation = attestation_;
        freshness = freshness_;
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
        address[] calldata payees,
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
            abi.encode(DOMAIN, block.chainid, address(this), SET_POLICY_TYPEHASH, machineId, dailyCap, payees, nonce, deadline),
            sig
        );
        Policy storage p = policies[machineId];
        p.dailyCap = dailyCap;
        p.epoch += 1;
        p.set = true;
        for (uint256 i = 0; i < payees.length; i++) {
            _payeeEpoch[machineId][payees[i]] = p.epoch;
        }
        emit PolicySet(machineId, dailyCap, payees);
    }

    function payService(
        bytes32 machineId,
        uint32 version,
        bytes32 manifestHash,
        address payee,
        uint256 amount,
        uint256 nonce,
        uint256 deadline,
        bytes calldata machinePubkey,
        bytes calldata sig
    ) external {
        FleetRegistry.Machine memory m = fleet.getMachine(machineId);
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
        // (4) valid spending policy
        Policy storage p = policies[machineId];
        if (!p.set) revert NoPolicy();
        if (_payeeEpoch[machineId][payee] != p.epoch) revert PayeeNotApproved(payee);
        if (amount == 0) revert ZeroAmount();
        uint256 day = block.timestamp / 1 days;
        uint256 spent = spentOnDay[machineId][day];
        if (spent + amount > p.dailyCap) revert OverDailyCap(spent, amount, p.dailyCap);
        if (balanceOf[machineId] < amount) revert InsufficientBalance(balanceOf[machineId], amount);
        // the machine's own ML-DSA-87 signature over this exact payment
        _checkDeadline(deadline);
        _useNonce(m.machineKeyHash, nonce);
        _verifyPQ(
            machinePubkey,
            m.machineKeyHash,
            abi.encode(
                DOMAIN, block.chainid, address(this), PAY_SERVICE_TYPEHASH,
                machineId, version, manifestHash, payee, amount, nonce, deadline
            ),
            sig
        );
        spentOnDay[machineId][day] = spent + amount;
        balanceOf[machineId] -= amount;
        _call(abi.encodeCall(IERC20.transfer, (payee, amount)));
        emit ServicePaid(machineId, payee, amount, spent + amount);
    }

    function isApprovedPayee(bytes32 machineId, address payee) external view returns (bool) {
        Policy storage p = policies[machineId];
        return p.set && _payeeEpoch[machineId][payee] == p.epoch;
    }

    /// @dev ERC-20 call that accepts tokens returning nothing or true.
    function _call(bytes memory data) internal {
        (bool ok, bytes memory ret) = address(token).call(data);
        if (!ok || (ret.length != 0 && !abi.decode(ret, (bool)))) revert TokenTransferFailed();
    }
}
