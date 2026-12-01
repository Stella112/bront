// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {PQAuth} from "./PQAuth.sol";
import {ReleaseRegistry} from "./ReleaseRegistry.sol";

/// @title IncidentFeed — sealed incident reports for a (demo) insurer (change order 10.4)
/// @notice For every recall, revocation, refused payment, fix publication and late fix acknowledgement, the
///         operator posts the hash of an incident report sealed with QoreSeal (ML-KEM-1024) to the insurer and the
///         auditor, signed with the operator's ML-DSA-87 key. One report per referenced transaction. The insurer's
///         ML-DSA-87 key (proof of possession) and ML-KEM-1024 key hash are registered here once, so anyone can
///         check who the reports are sealed to. The report content stays confidential; its existence, timing and
///         the transaction it is about are public.
contract IncidentFeed is PQAuth {
    bytes32 public constant REGISTER_INSURER_TYPEHASH =
        keccak256("RegisterInsurer(bytes32 insurerKeyHash,bytes32 insurerKemKeyHash)");
    bytes32 public constant POST_INCIDENT_TYPEHASH = keccak256(
        "PostIncident(bytes32 machineId,uint8 kind,bytes32 envelopeHash,bytes32 refTxHash,string uri,uint256 nonce,uint256 deadline)"
    );

    uint8 public constant KIND_RECALL = 1;
    uint8 public constant KIND_REVOCATION = 2;
    uint8 public constant KIND_REFUSED_PAYMENT = 3;
    uint8 public constant KIND_FIX_PUBLISHED = 4;
    uint8 public constant KIND_LATE_FIX_ACK = 5;

    struct Incident {
        bytes32 machineId; // 0 for fleet-wide events (recall, fix)
        uint8 kind;
        bytes32 envelopeHash; // keccak256 of the sealed report bytes
        string uri; // where the ciphertext is served
        uint64 postedAt;
    }

    ReleaseRegistry public immutable releases;
    address public immutable admin;
    bytes32 public insurerKeyHash;
    bytes32 public insurerKemKeyHash;
    mapping(bytes32 => Incident) internal _incidents; // refTxHash => report
    bytes32[] public refTxs;

    error NotAdmin();
    error InsurerAlreadySet();
    error InvalidKind();
    error DuplicateReport();
    error UnknownReport();

    event InsurerRegistered(bytes32 insurerKeyHash, bytes32 insurerKemKeyHash);
    event IncidentPosted(bytes32 indexed refTxHash, bytes32 indexed machineId, uint8 indexed kind, bytes32 envelopeHash, string uri);

    constructor(ReleaseRegistry releases_) {
        releases = releases_;
        admin = msg.sender;
    }

    /// @notice One-time: the insurer proves possession of its ML-DSA-87 key and names its ML-KEM-1024 key.
    function registerInsurer(bytes calldata insurerPubkey, bytes32 kemKeyHash, bytes calldata popSig) external {
        if (msg.sender != admin) revert NotAdmin();
        if (insurerKeyHash != bytes32(0)) revert InsurerAlreadySet();
        bytes32 kh = keccak256(insurerPubkey);
        _verifyPQ(insurerPubkey, kh, abi.encode(DOMAIN, block.chainid, address(this), REGISTER_INSURER_TYPEHASH, kh, kemKeyHash), popSig);
        insurerKeyHash = kh;
        insurerKemKeyHash = kemKeyHash;
        emit InsurerRegistered(kh, kemKeyHash);
    }

    function postIncident(
        bytes32 machineId,
        uint8 kind,
        bytes32 envelopeHash,
        bytes32 refTxHash,
        string calldata uri,
        bytes calldata operatorPubkey,
        uint256 nonce,
        uint256 deadline,
        bytes calldata sig
    ) external {
        if (kind < KIND_RECALL || kind > KIND_LATE_FIX_ACK) revert InvalidKind();
        if (_incidents[refTxHash].postedAt != 0) revert DuplicateReport();
        _checkDeadline(deadline);
        bytes32 opHash = releases.roleKeyHash(releases.OPERATOR());
        _useNonce(opHash, nonce);
        _verifyPQ(
            operatorPubkey,
            opHash,
            abi.encode(DOMAIN, block.chainid, address(this), POST_INCIDENT_TYPEHASH, machineId, kind, envelopeHash, refTxHash, uri, nonce, deadline),
            sig
        );
        _incidents[refTxHash] = Incident(machineId, kind, envelopeHash, uri, uint64(block.timestamp));
        refTxs.push(refTxHash);
        emit IncidentPosted(refTxHash, machineId, kind, envelopeHash, uri);
    }

    function getIncident(bytes32 refTxHash) external view returns (Incident memory i) {
        i = _incidents[refTxHash];
        if (i.postedAt == 0) revert UnknownReport();
    }

    /// @notice True when `envelope` is exactly the report posted for `refTxHash` (the insurer checks before opening).
    function matchesEnvelope(bytes32 refTxHash, bytes calldata envelope) external view returns (bool) {
        Incident storage i = _incidents[refTxHash];
        return i.postedAt != 0 && keccak256(envelope) == i.envelopeHash;
    }

    function incidentCount() external view returns (uint256) {
        return refTxs.length;
    }
}
