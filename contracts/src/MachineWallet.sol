// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {PQAuth} from "./PQAuth.sol";
import {ReleaseRegistry} from "./ReleaseRegistry.sol";
import {FleetRegistry} from "./FleetRegistry.sol";
import {Attestation} from "./Attestation.sol";
import {HardwareKeyRegistry} from "./HardwareKeyRegistry.sol";
import {IERC20} from "./interfaces/IERC20.sol";
// OpenZeppelin Contracts 5.6.1 (MIT, audited): WebAuthn assertion + P-256 verification. Diana has no RIP-7212
// precompile (probed 1 Dec 2026: 0x…0100 has no code), so OZ P256 falls back to its Solidity implementation.
import {WebAuthn} from "@openzeppelin/contracts/utils/cryptography/WebAuthn.sol";

/// @title MachineWallet — the Trust Gate, two-sided (v5)
/// @notice A machine pays ANOTHER MACHINE (a provider) only if, right now:
///         the payer has (1) an active maker credential, (2) fresh attestation, (3) approved firmware it actually
///         runs, (4) a policy for that service category — within the category's daily cap and per-payment maximum,
///         and, if the operator listed approved providers, to one of them — (5) no revocation; (6) its release is
///         not recalled; and the PROVIDER is itself a registered provider of that category, active, freshly attested
///         on an approved, non-recalled release. Money goes into escrow; the provider's ML-DSA-87 delivery receipt
///         releases it, or the payer reclaims it after RECEIPT_WINDOW blocks.
///         v4 (change orders 9.4 + 10.3): per-category caps, per-payment maximum, approved providers, a single-use
///         expiring operator override for one payment above the caps, and machines with a bound hardware key
///         (passkey) must also present a WebAuthn P-256 assertion over the same payment.
///         v5: receipts are held for DISPUTE_WINDOW blocks, during which the payer can dispute and the operator
///         decides; a machine that makes more than its hourly payment limit is frozen until the operator unfreezes it.
///         Token: fUSD on Diana (0x97143B771D34ddb9130b807b135Ae675A5a963CA, 6 decimals; DEPLOYMENTS.md).
contract MachineWallet is PQAuth {
    bytes32 public constant SET_POLICY_TYPEHASH = keccak256(
        "SetPolicy(bytes32 machineId,bytes32[] categories,uint256[] dailyCaps,uint256[] perTxMax,bytes32[] providers,uint256 nonce,uint256 deadline)"
    );
    /// The payer signs the firmware it is RUNNING (must equal what it attested), the provider and the category.
    bytes32 public constant PAY_SERVICE_TYPEHASH = keccak256(
        "PayService(bytes32 machineId,bytes32 providerId,bytes32 category,uint32 version,bytes32 manifestHash,uint256 amount,uint256 nonce,uint256 deadline)"
    );
    /// The operator lets ONE payment (identified by the hash of the payer's signed PayService message) exceed caps.
    bytes32 public constant OVERRIDE_TYPEHASH = keccak256("Override(bytes32 machineId,bytes32 paymentHash,uint256 expiresAt)");
    bytes32 public constant CONFIRM_DELIVERY_TYPEHASH = keccak256(
        "ConfirmDelivery(bytes32 paymentId,uint256 units,bytes32 resultHash,uint256 nonce,uint256 deadline)"
    );
    bytes32 public constant RECLAIM_TYPEHASH = keccak256("Reclaim(bytes32 paymentId,uint256 nonce,uint256 deadline)");
    bytes32 public constant WITHDRAW_TYPEHASH =
        keccak256("Withdraw(bytes32 machineId,address to,uint256 amount,uint256 nonce,uint256 deadline)");
    // v5: dispute window on receipts + velocity freeze
    bytes32 public constant DISPUTE_TYPEHASH = keccak256("Dispute(bytes32 paymentId,bytes32 reasonHash,uint256 nonce,uint256 deadline)");
    bytes32 public constant RESOLVE_DISPUTE_TYPEHASH =
        keccak256("ResolveDispute(bytes32 paymentId,bool payProvider,uint256 nonce,uint256 deadline)");
    bytes32 public constant SET_VELOCITY_TYPEHASH =
        keccak256("SetVelocity(bytes32 machineId,uint32 maxPaymentsPerHour,uint256 nonce,uint256 deadline)");
    bytes32 public constant UNFREEZE_TYPEHASH = keccak256("Unfreeze(bytes32 machineId,uint256 nonce,uint256 deadline)");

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
    uint8 public constant CONFIRMED = 4; // v5: receipt signed, held for the dispute window
    uint8 public constant DISPUTED = 5; // v5: payer disputed the receipt; the operator decides
    uint8 public constant REFUNDED = 6; // v5: operator ruled for the payer

    uint8 internal constant MODE_PLAIN = 0;
    uint8 internal constant MODE_OVERRIDE = 1;
    uint8 internal constant MODE_PASSKEY = 2;

    struct PayArgs {
        bytes32 machineId;
        bytes32 providerId;
        bytes32 category;
        uint32 version;
        bytes32 manifestHash;
        uint256 amount;
        uint256 nonce;
        uint256 deadline;
    }

    struct Policy {
        uint64 epoch; // bumps on every setPolicy so old categories and providers drop out
        bool set;
        bool providersRestricted; // false: any trusted provider of an allowed category
    }

    struct CategoryPolicy {
        uint256 dailyCap;
        uint256 perTxMax;
        uint64 epoch;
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
        uint64 confirmedBlock; // v5: block of the provider's receipt (start of the dispute window)
    }

    IERC20 public immutable token;
    ReleaseRegistry public immutable releases;
    FleetRegistry public immutable fleet;
    Attestation public immutable attestation;
    HardwareKeyRegistry public immutable hardwareKeys;
    uint256 public immutable freshness; // seconds an attestation stays fresh
    uint64 public immutable receiptWindow; // blocks a provider has to confirm delivery
    uint64 public immutable disputeWindow; // v5: blocks the payer has to dispute a receipt (0 = release at once)
    uint32 public immutable defaultMaxPaymentsPerHour; // v5: velocity limit per machine (0 = off)

    mapping(bytes32 => uint256) public balanceOf; // machineId => fUSD held for it (providers earn into it)
    mapping(bytes32 => Policy) public policies;
    mapping(bytes32 => mapping(bytes32 => CategoryPolicy)) public categoryPolicy; // machine => category => policy
    mapping(bytes32 => mapping(bytes32 => uint64)) internal _providerEpoch; // machine => provider => epoch
    mapping(bytes32 => mapping(uint256 => uint256)) public spentOnDay; // machine => day => all categories (incl. escrow)
    mapping(bytes32 => mapping(bytes32 => mapping(uint256 => uint256))) public categorySpentOnDay; // machine => cat => day
    mapping(bytes32 => bool) public overrideUsed; // paymentHash => used
    mapping(bytes32 => Payment) internal _payments;
    mapping(bytes32 => bool) public frozen; // v5: machineId => frozen by the velocity limit
    mapping(bytes32 => uint32) public velocityOverride; // v5: operator-set limit (0 = use the default)
    mapping(bytes32 => mapping(uint256 => uint256)) public paymentsInHour; // v5: machine => hour => count

    // the payer's checks, one error each
    error NoMakerCredential();
    error MachineRevoked();
    error AttestationStale(uint64 lastFreshAt);
    error FirmwareNotApproved(uint32 version);
    error FirmwareMismatch(uint32 runningVersion, uint32 attestedVersion);
    error ReleaseRecalled();
    error NoPolicy();
    error CategoryNotAllowed(bytes32 category);
    error ProviderNotApproved(bytes32 providerId);
    // the other side
    error ProviderNotTrusted(uint8 reason);
    // limits
    error OverDailyCap(uint256 spentToday, uint256 amount, uint256 dailyCap);
    error OverPerTxMax(uint256 amount, uint256 perTxMax);
    error InsufficientBalance(uint256 balance, uint256 amount);
    error PolicyLengthMismatch();
    // override + hardware key
    error OverrideExpired(uint256 expiresAt);
    error OverrideAlreadyUsed();
    error HardwareKeyRequired();
    error NoHardwareKey();
    error InvalidHardwareSignature();
    // escrow + misc
    error UnknownMachine();
    error ZeroAmount();
    error TokenTransferFailed();
    error PaymentExists();
    error UnknownPayment();
    error PaymentNotEscrowed(uint8 status);
    error ReceiptWindowOpen(uint64 openUntilBlock);
    // v5
    error MachineFrozen();
    error NotFrozen();
    error DisputeWindowOpen(uint64 openUntilBlock);
    error DisputeWindowClosed(uint64 closedAfterBlock);
    error PaymentNotConfirmed(uint8 status);
    error PaymentNotDisputed(uint8 status);

    event Deposited(bytes32 indexed machineId, address indexed from, uint256 amount);
    event PolicySet(bytes32 indexed machineId, bytes32[] categories, uint256[] dailyCaps, uint256[] perTxMax, bytes32[] providers);
    event PaymentEscrowed(bytes32 indexed paymentId, bytes32 indexed payer, bytes32 indexed provider, bytes32 category, uint256 amount, uint256 spentToday);
    event OverrideUsed(bytes32 indexed paymentId, bytes32 indexed machineId, bytes32 paymentHash);
    event PasskeyVerified(bytes32 indexed paymentId, bytes32 indexed machineId);
    event DeliveryConfirmed(bytes32 indexed paymentId, bytes32 indexed provider, uint256 units, bytes32 resultHash);
    event PaymentReclaimed(bytes32 indexed paymentId, bytes32 indexed payer, uint256 amount);
    event Withdrawn(bytes32 indexed machineId, address indexed to, uint256 amount);
    event PaymentReleased(bytes32 indexed paymentId, bytes32 indexed provider, uint256 amount);
    event PaymentDisputed(bytes32 indexed paymentId, bytes32 indexed payer, bytes32 reasonHash);
    event DisputeResolved(bytes32 indexed paymentId, bool payProvider, uint256 amount);
    event MachineFrozenByVelocity(bytes32 indexed machineId, uint256 paymentsThisHour, uint32 limit);
    event MachineUnfrozen(bytes32 indexed machineId);
    event VelocitySet(bytes32 indexed machineId, uint32 maxPaymentsPerHour);

    constructor(
        IERC20 token_,
        ReleaseRegistry releases_,
        FleetRegistry fleet_,
        Attestation attestation_,
        HardwareKeyRegistry hardwareKeys_,
        uint256 freshness_,
        uint64 receiptWindow_,
        uint64 disputeWindow_,
        uint32 defaultMaxPaymentsPerHour_
    ) {
        token = token_;
        releases = releases_;
        fleet = fleet_;
        attestation = attestation_;
        hardwareKeys = hardwareKeys_;
        freshness = freshness_;
        receiptWindow = receiptWindow_;
        disputeWindow = disputeWindow_;
        defaultMaxPaymentsPerHour = defaultMaxPaymentsPerHour_;
    }

    /// @notice Fund a machine. Approve this contract for the EXACT amount first.
    function deposit(bytes32 machineId, uint256 amount) external {
        if (!fleet.getMachine(machineId).registered) revert UnknownMachine();
        if (amount == 0) revert ZeroAmount();
        balanceOf[machineId] += amount;
        _call(abi.encodeCall(IERC20.transferFrom, (msg.sender, address(this), amount)));
        emit Deposited(machineId, msg.sender, amount);
    }

    /// @notice Operator (ML-DSA-87) sets the machine's spending policy: per category a daily cap and a per-payment
    ///         maximum; optionally a list of approved providers (empty = any trusted provider of those categories).
    function setPolicy(
        bytes32 machineId,
        bytes32[] calldata categories,
        uint256[] calldata dailyCaps,
        uint256[] calldata perTxMax,
        bytes32[] calldata providers,
        bytes calldata operatorPubkey,
        uint256 nonce,
        uint256 deadline,
        bytes calldata sig
    ) external {
        if (!fleet.getMachine(machineId).registered) revert UnknownMachine();
        if (categories.length != dailyCaps.length || categories.length != perTxMax.length) revert PolicyLengthMismatch();
        _checkDeadline(deadline);
        bytes32 opHash = releases.roleKeyHash(releases.OPERATOR());
        _useNonce(opHash, nonce);
        _verifyPQ(
            operatorPubkey,
            opHash,
            abi.encode(
                DOMAIN, block.chainid, address(this), SET_POLICY_TYPEHASH,
                machineId, categories, dailyCaps, perTxMax, providers, nonce, deadline
            ),
            sig
        );
        Policy storage p = policies[machineId];
        p.epoch += 1;
        p.set = true;
        p.providersRestricted = providers.length > 0;
        for (uint256 i = 0; i < categories.length; i++) {
            categoryPolicy[machineId][categories[i]] = CategoryPolicy(dailyCaps[i], perTxMax[i], p.epoch);
        }
        for (uint256 i = 0; i < providers.length; i++) {
            _providerEpoch[machineId][providers[i]] = p.epoch;
        }
        emit PolicySet(machineId, categories, dailyCaps, perTxMax, providers);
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

    /// @notice The bytes the payer signs with ML-DSA-87; their keccak256 is the `paymentHash` an override names and
    ///         the WebAuthn challenge a passkey signs.
    function payServiceMessage(PayArgs memory a) public view returns (bytes memory) {
        return abi.encode(
            DOMAIN, block.chainid, address(this), PAY_SERVICE_TYPEHASH,
            a.machineId, a.providerId, a.category, a.version, a.manifestHash, a.amount, a.nonce, a.deadline
        );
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
    ) external returns (bytes32) {
        return _pay(PayArgs(machineId, providerId, category, version, manifestHash, amount, nonce, deadline), machinePubkey, sig, MODE_PLAIN);
    }

    /// @notice One payment above the category caps, allowed by a single-use, expiring operator ML-DSA-87 signature.
    function payServiceWithOverride(
        PayArgs calldata a,
        bytes calldata machinePubkey,
        bytes calldata sig,
        uint256 expiresAt,
        bytes calldata operatorPubkey,
        bytes calldata operatorSig
    ) external returns (bytes32) {
        if (block.timestamp > expiresAt) revert OverrideExpired(expiresAt);
        bytes32 paymentHash = keccak256(payServiceMessage(a));
        if (overrideUsed[paymentHash]) revert OverrideAlreadyUsed();
        _verifyPQ(
            operatorPubkey,
            releases.roleKeyHash(releases.OPERATOR()),
            abi.encode(DOMAIN, block.chainid, address(this), OVERRIDE_TYPEHASH, a.machineId, paymentHash, expiresAt),
            operatorSig
        );
        overrideUsed[paymentHash] = true;
        bytes32 paymentId = _pay(a, machinePubkey, sig, MODE_OVERRIDE);
        if (paymentId != bytes32(0)) emit OverrideUsed(paymentId, a.machineId, paymentHash);
        return paymentId;
    }

    /// @notice Payment by a machine with a bound hardware key: the ML-DSA-87 signature AND a WebAuthn (passkey,
    ///         P-256) assertion whose challenge is keccak256 of the same signed PayService message.
    function payServiceWithPasskey(
        PayArgs calldata a,
        bytes calldata machinePubkey,
        bytes calldata sig,
        WebAuthn.WebAuthnAuth calldata auth
    ) external returns (bytes32) {
        (bool bound, bytes32 qx, bytes32 qy) = hardwareKeys.hardwareKey(a.machineId);
        if (!bound) revert NoHardwareKey();
        bytes memory challenge = abi.encodePacked(keccak256(payServiceMessage(a)));
        // requireUV = false: user PRESENCE is required (UP flag), biometric verification is optional
        if (!WebAuthn.verify(challenge, auth, qx, qy, false)) revert InvalidHardwareSignature();
        bytes32 paymentId = _pay(a, machinePubkey, sig, MODE_PASSKEY);
        if (paymentId != bytes32(0)) emit PasskeyVerified(paymentId, a.machineId);
        return paymentId;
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

    function _pay(PayArgs memory a, bytes calldata machinePubkey, bytes calldata sig, uint8 mode) internal returns (bytes32 paymentId) {
        FleetRegistry.Machine memory m = _checkPayer(a.machineId, a.version, a.manifestHash);
        // v5: a machine frozen by the velocity limit pays nothing until the operator unfreezes it
        if (frozen[a.machineId]) revert MachineFrozen();
        // a machine with a hardware key pays only with both signatures
        if (mode != MODE_PASSKEY) {
            (bool bound,,) = hardwareKeys.hardwareKey(a.machineId);
            if (bound) revert HardwareKeyRequired();
        }
        // (4) valid spending policy for this category (+ approved provider when the operator listed some)
        Policy storage p = policies[a.machineId];
        if (!p.set) revert NoPolicy();
        CategoryPolicy memory cp = categoryPolicy[a.machineId][a.category];
        if (cp.epoch != p.epoch) revert CategoryNotAllowed(a.category);
        if (p.providersRestricted && _providerEpoch[a.machineId][a.providerId] != p.epoch) revert ProviderNotApproved(a.providerId);
        // the other side must be trusted too
        uint8 why = providerTrust(a.providerId, a.category);
        if (why != 0) revert ProviderNotTrusted(why);
        if (a.amount == 0) revert ZeroAmount();
        uint256 day = block.timestamp / 1 days;
        uint256 spent = categorySpentOnDay[a.machineId][a.category][day];
        if (mode != MODE_OVERRIDE) {
            if (a.amount > cp.perTxMax) revert OverPerTxMax(a.amount, cp.perTxMax);
            if (spent + a.amount > cp.dailyCap) revert OverDailyCap(spent, a.amount, cp.dailyCap);
        }
        if (balanceOf[a.machineId] < a.amount) revert InsufficientBalance(balanceOf[a.machineId], a.amount);
        // the payer's own ML-DSA-87 signature over this exact payment
        _checkDeadline(a.deadline);
        _useNonce(m.machineKeyHash, a.nonce);
        _verifyPQ(machinePubkey, m.machineKeyHash, payServiceMessage(a), sig);
        // v5: velocity limit. A refusal (revert) cannot leave a trace, so the payment that goes over the limit is
        // NOT reverted: it is not made, the machine is frozen (persisted), and the tx succeeds with paymentId 0.
        uint32 lim = maxPaymentsPerHour(a.machineId);
        if (lim != 0) {
            uint256 hour = block.timestamp / 1 hours;
            uint256 count = ++paymentsInHour[a.machineId][hour];
            if (count > lim) {
                frozen[a.machineId] = true;
                emit MachineFrozenByVelocity(a.machineId, count, lim);
                return bytes32(0);
            }
        }
        paymentId = keccak256(abi.encode(a.machineId, a.providerId, a.nonce));
        if (_payments[paymentId].status != 0) revert PaymentExists();
        _payments[paymentId] = Payment(a.machineId, a.providerId, a.category, a.amount, uint64(block.number), ESCROWED, 0, bytes32(0), 0);
        categorySpentOnDay[a.machineId][a.category][day] = spent + a.amount;
        spentOnDay[a.machineId][day] += a.amount;
        balanceOf[a.machineId] -= a.amount;
        emit PaymentEscrowed(paymentId, a.machineId, a.providerId, a.category, a.amount, spent + a.amount);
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
        pay.units = units;
        pay.resultHash = resultHash;
        emit DeliveryConfirmed(paymentId, pay.provider, units, resultHash);
        if (disputeWindow == 0) {
            pay.status = RELEASED;
            balanceOf[pay.provider] += pay.amount;
            emit PaymentReleased(paymentId, pay.provider, pay.amount);
        } else {
            // v5: held for the dispute window; finalize() releases it afterwards
            pay.status = CONFIRMED;
            pay.confirmedBlock = uint64(block.number);
        }
    }

    /// @notice v5: after the dispute window, anyone may release a confirmed payment to the provider (no signature:
    ///         the outcome is fixed by the provider's receipt and the payer's silence).
    function finalize(bytes32 paymentId) external {
        Payment storage pay = _payments[paymentId];
        if (pay.status == 0) revert UnknownPayment();
        if (pay.status != CONFIRMED) revert PaymentNotConfirmed(pay.status);
        uint64 openUntil = pay.confirmedBlock + disputeWindow;
        if (block.number <= openUntil) revert DisputeWindowOpen(openUntil);
        pay.status = RELEASED;
        balanceOf[pay.provider] += pay.amount;
        emit PaymentReleased(paymentId, pay.provider, pay.amount);
    }

    /// @notice v5: within the dispute window the PAYER (ML-DSA-87) can dispute a receipt, e.g. because the result it
    ///         received does not match the receipt's resultHash. The money stays held until the operator decides.
    function dispute(
        bytes32 paymentId,
        bytes32 reasonHash,
        uint256 nonce,
        uint256 deadline,
        bytes calldata machinePubkey,
        bytes calldata sig
    ) external {
        Payment storage pay = _payments[paymentId];
        if (pay.status == 0) revert UnknownPayment();
        if (pay.status != CONFIRMED) revert PaymentNotConfirmed(pay.status);
        uint64 openUntil = pay.confirmedBlock + disputeWindow;
        if (block.number > openUntil) revert DisputeWindowClosed(openUntil);
        FleetRegistry.Machine memory m = fleet.getMachine(pay.payer);
        _checkDeadline(deadline);
        _useNonce(m.machineKeyHash, nonce);
        _verifyPQ(
            machinePubkey,
            m.machineKeyHash,
            abi.encode(DOMAIN, block.chainid, address(this), DISPUTE_TYPEHASH, paymentId, reasonHash, nonce, deadline),
            sig
        );
        pay.status = DISPUTED;
        emit PaymentDisputed(paymentId, pay.payer, reasonHash);
    }

    /// @notice v5: the operator (ML-DSA-87) decides a disputed payment: pay the provider, or refund the payer.
    function resolveDispute(
        bytes32 paymentId,
        bool payProvider,
        uint256 nonce,
        uint256 deadline,
        bytes calldata operatorPubkey,
        bytes calldata sig
    ) external {
        Payment storage pay = _payments[paymentId];
        if (pay.status == 0) revert UnknownPayment();
        if (pay.status != DISPUTED) revert PaymentNotDisputed(pay.status);
        _checkDeadline(deadline);
        bytes32 opHash = releases.roleKeyHash(releases.OPERATOR());
        _useNonce(opHash, nonce);
        _verifyPQ(
            operatorPubkey,
            opHash,
            abi.encode(DOMAIN, block.chainid, address(this), RESOLVE_DISPUTE_TYPEHASH, paymentId, payProvider, nonce, deadline),
            sig
        );
        if (payProvider) {
            pay.status = RELEASED;
            balanceOf[pay.provider] += pay.amount;
        } else {
            pay.status = REFUNDED;
            balanceOf[pay.payer] += pay.amount;
        }
        emit DisputeResolved(paymentId, payProvider, pay.amount);
    }

    /// @notice v5: the velocity limit that applies to a machine (payments per clock hour; 0 = off).
    function maxPaymentsPerHour(bytes32 machineId) public view returns (uint32) {
        uint32 o = velocityOverride[machineId];
        return o != 0 ? o : defaultMaxPaymentsPerHour;
    }

    /// @notice v5: the operator (ML-DSA-87) sets one machine's velocity limit (0 = back to the default).
    function setVelocity(
        bytes32 machineId,
        uint32 maxPerHour,
        uint256 nonce,
        uint256 deadline,
        bytes calldata operatorPubkey,
        bytes calldata sig
    ) external {
        if (!fleet.getMachine(machineId).registered) revert UnknownMachine();
        _checkDeadline(deadline);
        bytes32 opHash = releases.roleKeyHash(releases.OPERATOR());
        _useNonce(opHash, nonce);
        _verifyPQ(
            operatorPubkey,
            opHash,
            abi.encode(DOMAIN, block.chainid, address(this), SET_VELOCITY_TYPEHASH, machineId, maxPerHour, nonce, deadline),
            sig
        );
        velocityOverride[machineId] = maxPerHour;
        emit VelocitySet(machineId, maxPerHour);
    }

    /// @notice v5: the operator (ML-DSA-87) unfreezes a machine; this hour's payment count starts again from zero.
    function unfreeze(bytes32 machineId, uint256 nonce, uint256 deadline, bytes calldata operatorPubkey, bytes calldata sig) external {
        if (!frozen[machineId]) revert NotFrozen();
        _checkDeadline(deadline);
        bytes32 opHash = releases.roleKeyHash(releases.OPERATOR());
        _useNonce(opHash, nonce);
        _verifyPQ(
            operatorPubkey,
            opHash,
            abi.encode(DOMAIN, block.chainid, address(this), UNFREEZE_TYPEHASH, machineId, nonce, deadline),
            sig
        );
        frozen[machineId] = false;
        paymentsInHour[machineId][block.timestamp / 1 hours] = 0;
        emit MachineUnfrozen(machineId);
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
    ///         v6: signed by BOTH the machine's own ML-DSA-87 key AND the operator's ML-DSA-87 key, over the same
    ///         Withdraw message. A stolen machine key alone can only pay approved providers within its caps (and is
    ///         frozen by the velocity limit); it cannot move the balance to an address of its choice. A revoked or
    ///         frozen machine's balance cannot be withdrawn.
    function withdraw(
        bytes32 machineId,
        address to,
        uint256 amount,
        uint256 nonce,
        uint256 deadline,
        bytes calldata machinePubkey,
        bytes calldata sig,
        bytes calldata operatorPubkey,
        bytes calldata operatorSig
    ) external {
        FleetRegistry.Machine memory m = fleet.getMachine(machineId);
        if (!m.registered) revert UnknownMachine();
        if (m.revoked) revert MachineRevoked();
        if (frozen[machineId]) revert MachineFrozen();
        if (amount == 0) revert ZeroAmount();
        if (balanceOf[machineId] < amount) revert InsufficientBalance(balanceOf[machineId], amount);
        _checkDeadline(deadline);
        bytes memory message = abi.encode(DOMAIN, block.chainid, address(this), WITHDRAW_TYPEHASH, machineId, to, amount, nonce, deadline);
        bytes32 opHash = releases.roleKeyHash(releases.OPERATOR());
        _useNonce(m.machineKeyHash, nonce);
        _useNonce(opHash, nonce);
        _verifyPQ(machinePubkey, m.machineKeyHash, message, sig);
        _verifyPQ(operatorPubkey, opHash, message, operatorSig);
        balanceOf[machineId] -= amount;
        _call(abi.encodeCall(IERC20.transfer, (to, amount)));
        emit Withdrawn(machineId, to, amount);
    }

    function getPayment(bytes32 paymentId) external view returns (Payment memory) {
        return _payments[paymentId];
    }

    function isCategoryAllowed(bytes32 machineId, bytes32 category) external view returns (bool) {
        Policy storage p = policies[machineId];
        return p.set && categoryPolicy[machineId][category].epoch == p.epoch;
    }

    function isProviderApproved(bytes32 machineId, bytes32 providerId) external view returns (bool) {
        Policy storage p = policies[machineId];
        return p.set && (!p.providersRestricted || _providerEpoch[machineId][providerId] == p.epoch);
    }

    /// @dev ERC-20 call that accepts tokens returning nothing or true.
    function _call(bytes memory data) internal {
        (bool ok, bytes memory ret) = address(token).call(data);
        if (!ok || (ret.length != 0 && !abi.decode(ret, (bool)))) revert TokenTransferFailed();
    }
}
