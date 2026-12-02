// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {BrontBase} from "./utils/BrontBase.sol";
import {RollupTrustCourt, IERC20Min} from "../src/RollupTrustCourt.sol";
import {PQAuth} from "../src/PQAuth.sol";

/// Change order 11.4 — rollup trust court (tests from 11.6): valid challenge slashes; invalid challenge reverts;
/// double slash reverts; a Merkle proof for the wrong batch reverts. Plus commitment signature / bond checks.
contract RollupTrustCourtTest is BrontBase {
    RollupTrustCourt court;
    bytes internal submitterPk = bytes("TEST bront-1 submitter ML-DSA public key");
    bytes32 skh;
    address victim = makeAddr("fleet-operator");
    address challenger = makeAddr("challenger");
    uint256 constant BOND = 100e6;
    bytes32 constant T_REG = keccak256("RegisterSubmitter(bytes32 submitterKeyHash)");
    bytes32 constant T_COMMIT = keccak256(
        "CommitBatch(bytes32 submitterKeyHash,uint256 batchIndex,bytes32 payRoot,uint64 batchTime,bytes32 anchorRef,uint256 nonce,uint256 deadline)"
    );
    bytes32 constant A = keccak256("agent-1");
    bytes32 constant P = keccak256("agent-2");
    uint256 recalledId;
    uint256 healthyId;

    function setUp() public override {
        super.setUp();
        court = new RollupTrustCourt(releases, IERC20Min(address(token)), 10e6, victim);
        skh = keccak256(submitterPk);
        court.registerSubmitter(submitterPk, _sig(submitterPk, abi.encode(DOMAIN, block.chainid, address(court), T_REG, skh)));
        token.mint(address(this), BOND);
        token.approve(address(court), BOND);
        court.postBond(skh, BOND);
        healthyId = _approvedRelease(V1_3);
        recalledId = _approvedRelease(V1_4);
        vm.warp(block.timestamp + 100);
        _recall(recalledId, 0, makerPk, keccak256("reason"), 2);
        _recall(recalledId, 1, auditorPk, keccak256("reason"), 2);
        vm.warp(block.timestamp + 100);
    }

    function _leaf(uint256 batch, uint256 payerRel, uint256 provRel, uint256 n) internal pure returns (RollupTrustCourt.PayLeaf memory) {
        return RollupTrustCourt.PayLeaf(batch, A, P, payerRel, provRel, 1000, n);
    }

    bytes32 constant T_LEAF = keccak256(
        "PayLeaf(uint256 batchIndex,bytes32 payerId,bytes32 providerId,uint256 payerReleaseId,uint256 providerReleaseId,uint256 amount,uint256 payIndex)"
    );

    /// computed locally (no external call, so vm.prank / vm.expectRevert apply to court.challenge)
    function _hash(RollupTrustCourt.PayLeaf memory l) internal pure returns (bytes32) {
        return keccak256(abi.encode(T_LEAF, l.batchIndex, l.payerId, l.providerId, l.payerReleaseId, l.providerReleaseId, l.amount, l.payIndex));
    }

    function test_leafHashMatchesContract() public view {
        RollupTrustCourt.PayLeaf memory l = _leaf(3, 1, 2, 4);
        assertEq(court.leafHash(l), _hash(l));
    }

    function _pair(bytes32 a, bytes32 b) internal pure returns (bytes32) {
        return a < b ? keccak256(abi.encodePacked(a, b)) : keccak256(abi.encodePacked(b, a));
    }

    function _commit(uint256 batch, bytes32 root, uint64 t, bytes memory pk, bytes memory signer) internal {
        uint256 n = _nonce();
        uint256 d = _deadline();
        bytes32 kh = keccak256(pk);
        bytes memory m = abi.encode(DOMAIN, block.chainid, address(court), T_COMMIT, kh, batch, root, t, bytes32("anchor"), n, d);
        court.commitBatch(batch, root, t, bytes32("anchor"), pk, n, d, _sig(signer, m));
    }

    /// two-leaf batch: [bad (payer on recalled release), good]
    function _badBatch(uint256 batch) internal returns (RollupTrustCourt.PayLeaf memory bad, RollupTrustCourt.PayLeaf memory good) {
        bad = _leaf(batch, recalledId, healthyId, 0);
        good = _leaf(batch, healthyId, healthyId, 1);
        _commit(batch, _pair(_hash(bad), _hash(good)), uint64(block.timestamp), submitterPk, submitterPk);
    }

    function _proof(bytes32 sibling) internal pure returns (bytes32[] memory p) {
        p = new bytes32[](1);
        p[0] = sibling;
    }

    function test_validChallengeSlashes() public {
        (RollupTrustCourt.PayLeaf memory bad, RollupTrustCourt.PayLeaf memory good) = _badBatch(7);
        vm.prank(challenger);
        court.challenge(skh, bad, _proof(_hash(good)), 1);
        assertEq(court.bond(skh), 0);
        assertEq(token.balanceOf(challenger), BOND / 2);
        assertEq(token.balanceOf(victim), BOND - BOND / 2);
    }

    function test_providerRecalledRuleSlashes() public {
        RollupTrustCourt.PayLeaf memory l = _leaf(8, healthyId, recalledId, 0);
        RollupTrustCourt.PayLeaf memory g = _leaf(8, healthyId, healthyId, 1);
        _commit(8, _pair(_hash(l), _hash(g)), uint64(block.timestamp), submitterPk, submitterPk);
        court.challenge(skh, l, _proof(_hash(g)), 2);
        assertEq(court.bond(skh), 0);
    }

    function test_invalidChallengeReverts() public {
        (, RollupTrustCourt.PayLeaf memory good) = _badBatch(7);
        RollupTrustCourt.PayLeaf memory bad = _leaf(7, recalledId, healthyId, 0);
        // the good payment broke no rule
        vm.expectRevert(abi.encodeWithSelector(RollupTrustCourt.RuleNotBroken.selector, uint8(1)));
        court.challenge(skh, good, _proof(_hash(bad)), 1);
        // wrong rule for the bad payment (its provider is fine)
        vm.expectRevert(abi.encodeWithSelector(RollupTrustCourt.RuleNotBroken.selector, uint8(2)));
        court.challenge(skh, bad, _proof(_hash(good)), 2);
        vm.expectRevert(RollupTrustCourt.InvalidRule.selector);
        court.challenge(skh, bad, _proof(_hash(good)), 9);
        assertEq(court.bond(skh), BOND);
    }

    function test_recallAfterBatchIsNotABreak() public {
        uint256 later = _approvedRelease(V1_5);
        RollupTrustCourt.PayLeaf memory l = _leaf(9, later, healthyId, 0);
        RollupTrustCourt.PayLeaf memory g = _leaf(9, healthyId, healthyId, 1);
        _commit(9, _pair(_hash(l), _hash(g)), uint64(block.timestamp), submitterPk, submitterPk);
        vm.warp(block.timestamp + 50);
        _recall(later, 0, makerPk, keccak256("r"), 2);
        _recall(later, 1, auditorPk, keccak256("r"), 2);
        vm.expectRevert(abi.encodeWithSelector(RollupTrustCourt.RuleNotBroken.selector, uint8(1)));
        court.challenge(skh, l, _proof(_hash(g)), 1);
    }

    function test_doubleSlashReverts() public {
        (RollupTrustCourt.PayLeaf memory bad, RollupTrustCourt.PayLeaf memory good) = _badBatch(7);
        court.challenge(skh, bad, _proof(_hash(good)), 1);
        vm.expectRevert(RollupTrustCourt.AlreadySlashed.selector);
        court.challenge(skh, bad, _proof(_hash(good)), 1);
    }

    function test_secondBadLeafAfterSlashHasNothingToSlash() public {
        RollupTrustCourt.PayLeaf memory b1 = _leaf(5, recalledId, healthyId, 0);
        RollupTrustCourt.PayLeaf memory b2 = _leaf(5, recalledId, healthyId, 1);
        _commit(5, _pair(_hash(b1), _hash(b2)), uint64(block.timestamp), submitterPk, submitterPk);
        court.challenge(skh, b1, _proof(_hash(b2)), 1);
        vm.expectRevert(RollupTrustCourt.NothingToSlash.selector);
        court.challenge(skh, b2, _proof(_hash(b1)), 1);
    }

    function test_proofForWrongBatchReverts() public {
        (RollupTrustCourt.PayLeaf memory bad, RollupTrustCourt.PayLeaf memory good) = _badBatch(7);
        // a second, clean batch
        RollupTrustCourt.PayLeaf memory c1 = _leaf(8, healthyId, healthyId, 0);
        RollupTrustCourt.PayLeaf memory c2 = _leaf(8, healthyId, healthyId, 1);
        _commit(8, _pair(_hash(c1), _hash(c2)), uint64(block.timestamp), submitterPk, submitterPk);
        // batch 7's bad leaf relabelled as batch 8, with batch 7's proof
        RollupTrustCourt.PayLeaf memory moved = _leaf(8, recalledId, healthyId, 0);
        vm.expectRevert(RollupTrustCourt.InvalidProof.selector);
        court.challenge(skh, moved, _proof(_hash(good)), 1);
        // and an uncommitted batch
        RollupTrustCourt.PayLeaf memory none = _leaf(99, recalledId, healthyId, 0);
        vm.expectRevert(RollupTrustCourt.UnknownBatch.selector);
        court.challenge(skh, none, _proof(_hash(good)), 1);
        bad; // silence
    }

    function test_commitNeedsSubmitterSignatureBondAndFreshNonce() public {
        bytes32 root = keccak256("root");
        vm.expectRevert(PQAuth.InvalidPQSignature.selector);
        _commit(1, root, uint64(block.timestamp), submitterPk, attackerPk);
        vm.expectRevert(RollupTrustCourt.UnknownSubmitter.selector);
        _commit(1, root, uint64(block.timestamp), attackerPk, attackerPk);
        vm.expectRevert(RollupTrustCourt.FutureBatch.selector);
        _commit(1, root, uint64(block.timestamp + 1), submitterPk, submitterPk);
        _commit(1, root, uint64(block.timestamp), submitterPk, submitterPk);
        vm.expectRevert(RollupTrustCourt.AlreadyCommitted.selector);
        _commit(1, root, uint64(block.timestamp), submitterPk, submitterPk);
        // an unbonded submitter cannot commit
        bytes memory pk2 = bytes("TEST second submitter");
        court.registerSubmitter(pk2, _sig(pk2, abi.encode(DOMAIN, block.chainid, address(court), T_REG, keccak256(pk2))));
        vm.expectRevert(RollupTrustCourt.BondTooLow.selector);
        _commit(1, root, uint64(block.timestamp), pk2, pk2);
    }

    function test_registrationNeedsProofOfPossession() public {
        bytes memory pk = bytes("TEST third submitter");
        vm.expectRevert(PQAuth.InvalidPQSignature.selector);
        court.registerSubmitter(pk, _sig(attackerPk, abi.encode(DOMAIN, block.chainid, address(court), T_REG, keccak256(pk))));
        vm.expectRevert(RollupTrustCourt.AlreadyRegistered.selector);
        court.registerSubmitter(submitterPk, _sig(submitterPk, abi.encode(DOMAIN, block.chainid, address(court), T_REG, skh)));
    }
}
