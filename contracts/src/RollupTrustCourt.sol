// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {PQAuth} from "./PQAuth.sol";
import {ReleaseRegistry} from "./ReleaseRegistry.sol";
import {MerkleProof} from "@openzeppelin/contracts/utils/cryptography/MerkleProof.sol";

interface IERC20Min {
    function transfer(address to, uint256 amount) external returns (bool);
    function transferFrom(address from, address to, uint256 amount) external returns (bool);
}

/// @title RollupTrustCourt — slashing for bront-1 batches that include a rule-breaking payment (change order 11.4)
/// @notice qledger-v1 (the x/rdk execution model) does not know BRONT's trust rules, so its own fraud proofs cannot
///         punish a batch that is arithmetically correct but includes a payment BRONT forbids. This court can:
///         1. a batch submitter registers an ML-DSA-87 key (proof of possession) and posts a bond (fUSD);
///         2. for every bront-1 batch it signs a commitment: the Merkle root of the PAYs it included, each leaf naming
///            the payer's and the provider's release at the batch time, plus the batch time and the x/rdk anchor ref;
///         3. anyone proves (Merkle proof against that signed root) that an included PAY broke a rule the chain can
///            check: the payer's or the provider's release was recalled (severity 2, stop payments) BEFORE the batch;
///         4. the submitter's whole bond is slashed: half to the challenger, half to the victim payee (the fleet operator).
///         Honest limits: the court checks the submitter's own signed statement (which release each machine was on);
///         that the commitment matches the anchored x/rdk batch is checked off-chain by the watchtower. Revocation has
///         no on-chain timestamp, so only the recall rule is enforceable here.
contract RollupTrustCourt is PQAuth {
    bytes32 public constant REGISTER_SUBMITTER_TYPEHASH = keccak256("RegisterSubmitter(bytes32 submitterKeyHash)");
    bytes32 public constant COMMIT_BATCH_TYPEHASH = keccak256(
        "CommitBatch(bytes32 submitterKeyHash,uint256 batchIndex,bytes32 payRoot,uint64 batchTime,bytes32 anchorRef,uint256 nonce,uint256 deadline)"
    );
    bytes32 public constant PAY_LEAF_TYPEHASH = keccak256(
        "PayLeaf(uint256 batchIndex,bytes32 payerId,bytes32 providerId,uint256 payerReleaseId,uint256 providerReleaseId,uint256 amount,uint256 payIndex)"
    );

    uint8 public constant RULE_PAYER_RECALLED = 1;
    uint8 public constant RULE_PROVIDER_RECALLED = 2;

    struct Commitment {
        bytes32 payRoot;
        uint64 batchTime;
        bytes32 anchorRef;
        uint64 committedAt;
    }

    struct PayLeaf {
        uint256 batchIndex;
        bytes32 payerId;
        bytes32 providerId;
        uint256 payerReleaseId;
        uint256 providerReleaseId;
        uint256 amount;
        uint256 payIndex;
    }

    ReleaseRegistry public immutable releases;
    IERC20Min public immutable bondToken;
    uint256 public immutable minBond;
    address public immutable victimPayee;

    mapping(bytes32 => bool) public submitterRegistered; // ML-DSA-87 key hash => registered
    mapping(bytes32 => uint256) public bond; // submitter key hash => bond
    mapping(bytes32 => mapping(uint256 => Commitment)) internal _commits; // submitter => batchIndex => commitment
    mapping(bytes32 => bool) public leafSlashed; // keccak(submitter, leafHash) => slashed

    error AlreadyRegistered();
    error UnknownSubmitter();
    error BondTooLow();
    error AlreadyCommitted();
    error FutureBatch();
    error UnknownBatch();
    error InvalidProof();
    error RuleNotBroken(uint8 rule);
    error InvalidRule();
    error AlreadySlashed();
    error TransferFailed();
    error NothingToSlash();

    event SubmitterRegistered(bytes32 indexed submitterKeyHash);
    event BondPosted(bytes32 indexed submitterKeyHash, address from, uint256 amount, uint256 total);
    event BatchCommitted(bytes32 indexed submitterKeyHash, uint256 indexed batchIndex, bytes32 payRoot, uint64 batchTime, bytes32 anchorRef);
    event Slashed(
        bytes32 indexed submitterKeyHash, uint256 indexed batchIndex, bytes32 leafHash, uint8 rule,
        address challenger, uint256 toChallenger, uint256 toVictim
    );

    constructor(ReleaseRegistry releases_, IERC20Min bondToken_, uint256 minBond_, address victimPayee_) {
        releases = releases_;
        bondToken = bondToken_;
        minBond = minBond_;
        victimPayee = victimPayee_;
    }

    /// @notice A batch submitter proves possession of its ML-DSA-87 key.
    function registerSubmitter(bytes calldata pubkey, bytes calldata popSig) external {
        bytes32 kh = keccak256(pubkey);
        if (submitterRegistered[kh]) revert AlreadyRegistered();
        _verifyPQ(pubkey, kh, abi.encode(DOMAIN, block.chainid, address(this), REGISTER_SUBMITTER_TYPEHASH, kh), popSig);
        submitterRegistered[kh] = true;
        emit SubmitterRegistered(kh);
    }

    /// @notice Anyone may top up a registered submitter's bond (bondToken, pulled with transferFrom).
    function postBond(bytes32 submitterKeyHash, uint256 amount) external {
        if (!submitterRegistered[submitterKeyHash]) revert UnknownSubmitter();
        if (!bondToken.transferFrom(msg.sender, address(this), amount)) revert TransferFailed();
        bond[submitterKeyHash] += amount;
        emit BondPosted(submitterKeyHash, msg.sender, amount, bond[submitterKeyHash]);
    }

    /// @notice The submitter's ML-DSA-87-signed statement of which PAYs a bront-1 batch included.
    function commitBatch(
        uint256 batchIndex,
        bytes32 payRoot,
        uint64 batchTime,
        bytes32 anchorRef,
        bytes calldata submitterPubkey,
        uint256 nonce,
        uint256 deadline,
        bytes calldata sig
    ) external {
        bytes32 kh = keccak256(submitterPubkey);
        if (!submitterRegistered[kh]) revert UnknownSubmitter();
        if (bond[kh] < minBond) revert BondTooLow();
        if (_commits[kh][batchIndex].committedAt != 0) revert AlreadyCommitted();
        if (batchTime > block.timestamp) revert FutureBatch();
        _checkDeadline(deadline);
        _useNonce(kh, nonce);
        _verifyPQ(
            submitterPubkey,
            kh,
            abi.encode(DOMAIN, block.chainid, address(this), COMMIT_BATCH_TYPEHASH, kh, batchIndex, payRoot, batchTime, anchorRef, nonce, deadline),
            sig
        );
        _commits[kh][batchIndex] = Commitment(payRoot, batchTime, anchorRef, uint64(block.timestamp));
        emit BatchCommitted(kh, batchIndex, payRoot, batchTime, anchorRef);
    }

    function leafHash(PayLeaf calldata l) public pure returns (bytes32) {
        return keccak256(
            abi.encode(PAY_LEAF_TYPEHASH, l.batchIndex, l.payerId, l.providerId, l.payerReleaseId, l.providerReleaseId, l.amount, l.payIndex)
        );
    }

    /// @notice Prove that a committed batch included a PAY that broke `rule`; slashes the submitter's whole bond.
    function challenge(bytes32 submitterKeyHash, PayLeaf calldata leaf, bytes32[] calldata proof, uint8 rule) external {
        Commitment memory c = _commits[submitterKeyHash][leaf.batchIndex];
        if (c.committedAt == 0) revert UnknownBatch();
        bytes32 lh = leafHash(leaf);
        if (!MerkleProof.verifyCalldata(proof, c.payRoot, lh)) revert InvalidProof();
        bytes32 slot = keccak256(abi.encode(submitterKeyHash, lh));
        if (leafSlashed[slot]) revert AlreadySlashed();

        uint256 releaseId;
        if (rule == RULE_PAYER_RECALLED) releaseId = leaf.payerReleaseId;
        else if (rule == RULE_PROVIDER_RECALLED) releaseId = leaf.providerReleaseId;
        else revert InvalidRule();
        if (!releases.isBlockedByRecall(releaseId) || releases.getRelease(releaseId).recalledAt > c.batchTime) {
            revert RuleNotBroken(rule);
        }

        leafSlashed[slot] = true;
        uint256 b = bond[submitterKeyHash];
        if (b == 0) revert NothingToSlash();
        bond[submitterKeyHash] = 0;
        uint256 toChallenger = b / 2;
        uint256 toVictim = b - toChallenger;
        if (toChallenger > 0 && !bondToken.transfer(msg.sender, toChallenger)) revert TransferFailed();
        if (toVictim > 0 && !bondToken.transfer(victimPayee, toVictim)) revert TransferFailed();
        emit Slashed(submitterKeyHash, leaf.batchIndex, lh, rule, msg.sender, toChallenger, toVictim);
    }

    function getCommitment(bytes32 submitterKeyHash, uint256 batchIndex) external view returns (Commitment memory) {
        return _commits[submitterKeyHash][batchIndex];
    }
}
