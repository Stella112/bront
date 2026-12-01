// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {PQAuth} from "./PQAuth.sol";
import {ReleaseRegistry} from "./ReleaseRegistry.sol";
import {FleetRegistry} from "./FleetRegistry.sol";
import {Attestation} from "./Attestation.sol";
import {IERC20} from "./interfaces/IERC20.sol";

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
