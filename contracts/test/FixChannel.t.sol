// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {BrontBase} from "./utils/BrontBase.sol";
import {FixChannel} from "../src/FixChannel.sol";
import {PQAuth} from "../src/PQAuth.sol";

/// Change order 9.3 — sealed fix channel (on-chain evidence part; sealing itself is off-chain, QoreSeal).
contract FixChannelTest is BrontBase {
    bytes32 constant R1 = keccak256("robot-1");
    bytes32 constant R2 = keccak256("robot-2");
    bytes32 constant REASON = keccak256("advisory BD-2026-01");
    bytes32 constant ENVELOPE = keccak256("sealed envelope bytes");
    bytes32 constant RECIPIENTS = keccak256("recipient list");
    string constant URI = "https://bront.example/vault/fix-1";
    uint256 v13;
    uint256 v14;

    function setUp() public override {
        super.setUp();
        v13 = _approvedRelease(V1_3);
        _registerMachine(R1);
        _registerMachine(R2);
        _attest(R1, V1_3);
        _attest(R2, V1_3);
    }

    function _publish(uint256 bad, uint256 good, uint8 role, bytes memory pk) internal returns (bytes32) {
        uint256 n = _nonce();
        uint256 d = _deadline();
        bytes memory m = abi.encode(
            DOMAIN, block.chainid, address(fixes), T_PUBLISH_FIX, bad, good, ENVELOPE, RECIPIENTS, uint32(2), URI, role, n, d
        );
        return fixes.publishFix(bad, good, ENVELOPE, RECIPIENTS, 2, URI, role, pk, n, d, _sig(pk, m));
    }

    function _ack(bytes32 id, bytes32 fixId, bytes32 manifest) internal {
        uint256 n = _nonce();
        uint256 d = _deadline();
        bytes memory mpk = _machinePk(id);
        bytes memory m = abi.encode(DOMAIN, block.chainid, address(fixes), T_ACK_FIX, id, fixId, manifest, n, d);
        fixes.ackFix(id, fixId, manifest, n, d, mpk, _sig(mpk, m));
    }

    function _recallAndFix() internal returns (bytes32 fixId) {
        _recall(v13, 0, makerPk, REASON, 2);
        _recall(v13, 1, auditorPk, REASON, 2);
        v14 = _approvedRelease(V1_4);
        vm.warp(block.timestamp + 600);
        _publish(v13, v14, 0, makerPk);
        fixId = _publish(v13, v14, 1, auditorPk);
    }

    function test_publishNeedsTwoRoles() public {
        _recall(v13, 0, makerPk, REASON, 2);
        _recall(v13, 1, auditorPk, REASON, 2);
        v14 = _approvedRelease(V1_4);
        bytes32 fixId = _publish(v13, v14, 0, makerPk);
        assertEq(fixes.getFix(fixId).publishedAt, 0, "one role is not enough");
        vm.expectRevert(abi.encodeWithSelector(FixChannel.RoleAlreadySigned.selector, uint8(0)));
        _publish(v13, v14, 0, makerPk);
        _publish(v13, v14, 2, operatorPk);
        assertEq(fixes.getFix(fixId).publishedAt, block.timestamp);
        assertEq(fixes.fixCount(), 1);
        vm.expectRevert(FixChannel.AlreadyPublished.selector);
        _publish(v13, v14, 1, auditorPk);
    }

    function test_publishNeedsRecalledRelease() public {
        v14 = _approvedRelease(V1_4);
        vm.expectRevert(FixChannel.NotRecalled.selector);
        _publish(v13, v14, 0, makerPk);
    }

    function test_publishNeedsApprovedFixedRelease() public {
        _recall(v13, 0, makerPk, REASON, 2);
        _recall(v13, 1, auditorPk, REASON, 2);
        uint256 pending = _propose(V1_4, _manifest(V1_4)); // proposed, not approved
        vm.expectRevert(FixChannel.FixedReleaseNotApproved.selector);
        _publish(v13, pending, 0, makerPk);
    }

    function test_publishNeedsRoleKey() public {
        _recall(v13, 0, makerPk, REASON, 2);
        _recall(v13, 1, auditorPk, REASON, 2);
        v14 = _approvedRelease(V1_4);
        uint256 n = _nonce();
        uint256 d = _deadline();
        bytes memory m = abi.encode(
            DOMAIN, block.chainid, address(fixes), T_PUBLISH_FIX, v13, v14, ENVELOPE, RECIPIENTS, uint32(2), URI, uint8(0), n, d
        );
        vm.expectRevert(PQAuth.InvalidPQSignature.selector);
        fixes.publishFix(v13, v14, ENVELOPE, RECIPIENTS, 2, URI, 0, makerPk, n, d, _sig(attackerPk, m));
    }

    function test_ackAndStats() public {
        bytes32 fixId = _recallAndFix();
        vm.warp(block.timestamp + 100);
        _ack(R1, fixId, _manifest(V1_4));
        vm.warp(block.timestamp + 200);
        _ack(R2, fixId, _manifest(V1_4));
        assertGt(fixes.ackedAt(fixId, R1), 0);
        (uint32 recipients, uint32 acks, uint64 recallToPublish, uint64 median) = fixes.fixStats(fixId);
        assertEq(recipients, 2);
        assertEq(acks, 2);
        assertEq(recallToPublish, 600);
        assertEq(median, 300); // delays 100, 300 -> index 1
    }

    function test_ackFromUnregisteredMachineReverts() public {
        bytes32 fixId = _recallAndFix();
        bytes32 ghost = keccak256("ghost");
        uint256 n = _nonce();
        uint256 d = _deadline();
        bytes memory mpk = _machinePk(ghost);
        bytes32 man = _manifest(V1_4);
        bytes memory m = abi.encode(DOMAIN, block.chainid, address(fixes), T_ACK_FIX, ghost, fixId, man, n, d);
        vm.expectRevert(FixChannel.UnknownMachine.selector);
        fixes.ackFix(ghost, fixId, man, n, d, mpk, _sig(mpk, m));
    }

    function test_ackFromRevokedMachineReverts() public {
        bytes32 fixId = _recallAndFix();
        _revokeMachine(R2);
        vm.expectRevert(FixChannel.MachineRevoked.selector);
        _ack(R2, fixId, _manifest(V1_4));
    }

    function test_ackWithWrongManifestReverts() public {
        bytes32 fixId = _recallAndFix();
        vm.expectRevert(FixChannel.WrongManifest.selector);
        _ack(R1, fixId, keccak256("something else"));
    }

    function test_doubleAckReverts() public {
        bytes32 fixId = _recallAndFix();
        _ack(R1, fixId, _manifest(V1_4));
        vm.expectRevert(FixChannel.AlreadyAcked.selector);
        _ack(R1, fixId, _manifest(V1_4));
    }

    function test_ackUnpublishedReverts() public {
        _recall(v13, 0, makerPk, REASON, 2);
        _recall(v13, 1, auditorPk, REASON, 2);
        v14 = _approvedRelease(V1_4);
        bytes32 fixId = _publish(v13, v14, 0, makerPk);
        vm.expectRevert(FixChannel.NotPublished.selector);
        _ack(R1, fixId, _manifest(V1_4));
        vm.expectRevert(FixChannel.UnknownFix.selector);
        _ack(R1, keccak256("nope"), _manifest(V1_4));
    }

    function test_ackNeedsMachineSignature() public {
        bytes32 fixId = _recallAndFix();
        uint256 n = _nonce();
        uint256 d = _deadline();
        bytes memory mpk = _machinePk(R1);
        bytes32 man = _manifest(V1_4);
        bytes memory m = abi.encode(DOMAIN, block.chainid, address(fixes), T_ACK_FIX, R1, fixId, man, n, d);
        vm.expectRevert(PQAuth.InvalidPQSignature.selector);
        fixes.ackFix(R1, fixId, man, n, d, mpk, _sig(attackerPk, m));
    }

    // ----- QCAI audit #1 (LOW): fixStats is bounded -----

    function _publishN(uint256 bad, uint256 good, uint32 n, uint8 role, bytes memory pk) internal returns (bytes32) {
        uint256 nonce = _nonce();
        uint256 d = _deadline();
        bytes memory m = abi.encode(
            DOMAIN, block.chainid, address(fixes), T_PUBLISH_FIX, bad, good, ENVELOPE, RECIPIENTS, n, URI, role, nonce, d
        );
        return fixes.publishFix(bad, good, ENVELOPE, RECIPIENTS, n, URI, role, pk, nonce, d, _sig(pk, m));
    }

    function test_recipientCountBounds() public {
        _recall(v13, 0, makerPk, REASON, 2);
        _recall(v13, 1, auditorPk, REASON, 2);
        v14 = _approvedRelease(V1_4);
        vm.expectRevert(FixChannel.InvalidRecipientCount.selector);
        _publishN(v13, v14, 0, 0, makerPk);
        uint32 tooMany = fixes.MAX_FIX_RECIPIENTS() + 1;
        vm.expectRevert(FixChannel.InvalidRecipientCount.selector);
        _publishN(v13, v14, tooMany, 0, makerPk);
    }

    function test_noMoreAcksThanRecipients() public {
        _recall(v13, 0, makerPk, REASON, 2);
        _recall(v13, 1, auditorPk, REASON, 2);
        v14 = _approvedRelease(V1_4);
        _publishN(v13, v14, 1, 0, makerPk);
        bytes32 fixId = _publishN(v13, v14, 1, 1, auditorPk);
        _ack(R1, fixId, _manifest(V1_4));
        vm.expectRevert(FixChannel.AllRecipientsAcked.selector);
        _ack(R2, fixId, _manifest(V1_4));
        (, uint32 acks,,) = fixes.fixStats(fixId);
        assertEq(acks, 1);
    }

    /// worst case: MAX_FIX_RECIPIENTS acks, median still computable in a view call within a normal gas budget
    function test_fixStatsWorstCaseGas() public {
        _recall(v13, 0, makerPk, REASON, 2);
        _recall(v13, 1, auditorPk, REASON, 2);
        v14 = _approvedRelease(V1_4);
        uint32 n = fixes.MAX_FIX_RECIPIENTS();
        _publishN(v13, v14, n, 0, makerPk);
        bytes32 fixId = _publishN(v13, v14, n, 1, auditorPk);
        for (uint256 i = 0; i < n; i++) {
            bytes32 id = keccak256(abi.encode("fleet", i));
            _registerMachine(id);
            vm.warp(block.timestamp + 1 + ((i * 7919) % 13)); // unsorted delays
            _ack(id, fixId, _manifest(V1_4));
        }
        uint256 g = gasleft();
        (, uint32 acks,,) = fixes.fixStats(fixId);
        uint256 used = g - gasleft();
        assertEq(acks, n);
        assertLt(used, 30_000_000, "fixStats must stay callable");
        emit log_named_uint("fixStats gas at MAX_FIX_RECIPIENTS acks", used);
    }
}

