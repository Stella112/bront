// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {PQAuth} from "./PQAuth.sol";
import {ReleaseRegistry} from "./ReleaseRegistry.sol";
import {FleetRegistry} from "./FleetRegistry.sol";
import {Attestation} from "./Attestation.sol";
import {IERC20} from "./interfaces/IERC20.sol";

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
