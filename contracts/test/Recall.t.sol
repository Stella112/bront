// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {BrontBase} from "./utils/BrontBase.sol";
import {ReleaseRegistry} from "../src/ReleaseRegistry.sol";
import {Attestation} from "../src/Attestation.sol";
import {MachineWallet} from "../src/MachineWallet.sol";
import {PQAuth} from "../src/PQAuth.sol";

/// Change order 9.1 — fleet recall.
contract RecallTest is BrontBase {
    bytes32 constant R1 = keccak256("robot-1");
    bytes32 constant REASON = keccak256("advisory BD-2026-01: unsafe charging current");
    uint8 constant STOP = 2;
    uint8 constant ADVISORY = 1;
    uint256 v13;

    function setUp() public override {
        super.setUp();
        v13 = _approvedRelease(V1_3);
        _healthyProvider();
        _healthyMachine(R1);
    }

    function test_oneRoleCannotRecall() public {
        _recall(v13, 0, makerPk, REASON, STOP);
        assertFalse(releases.getRelease(v13).recalled);
        _pay(R1, 1e6); // still pays
    }

    function test_sameRoleTwiceCannotRecall() public {
        _recall(v13, 0, makerPk, REASON, STOP);
        vm.expectRevert(abi.encodeWithSelector(ReleaseRegistry.RoleAlreadySigned.selector, uint8(0)));
        _recall(v13, 0, makerPk, REASON, STOP);
        assertFalse(releases.getRelease(v13).recalled);
    }

    function test_twoRolesRecall() public {
        _recall(v13, 0, makerPk, REASON, STOP);
        _recall(v13, 1, auditorPk, REASON, STOP);
        ReleaseRegistry.Release memory r = releases.getRelease(v13);
        assertTrue(r.recalled);
        assertEq(r.recalledAt, block.timestamp);
        assertEq(r.recallReason, REASON);
        assertTrue(releases.isBlockedByRecall(v13));
        assertEq(releases.recallFloor(ROBOT), V1_3);
    }

    function test_secondVoteMustMatchReasonAndSeverity() public {
        _recall(v13, 0, makerPk, REASON, STOP);
        vm.expectRevert(ReleaseRegistry.RecallMismatch.selector);
        _recall(v13, 1, auditorPk, keccak256("other"), STOP);
        vm.expectRevert(ReleaseRegistry.RecallMismatch.selector);
        _recall(v13, 1, auditorPk, REASON, ADVISORY);
    }

    function test_recallNeedsRoleKey() public {
        uint256 n = _nonce();
        uint256 d = _deadline();
        bytes memory m = abi.encode(DOMAIN, block.chainid, address(releases), T_RECALL_RELEASE, v13, REASON, STOP, uint8(0), n, d);
        vm.expectRevert(PQAuth.InvalidPQSignature.selector);
        releases.recallRelease(v13, REASON, STOP, 0, makerPk, n, d, _sig(attackerPk, m));
    }

    function test_invalidSeverity() public {
        vm.expectRevert(ReleaseRegistry.InvalidSeverity.selector);
        _recall(v13, 0, makerPk, REASON, 3);
    }

    /// a fresh attestation does not save a recalled release
    function test_paymentWithFreshAttestationOnRecalledReleaseReverts() public {
        _attest(R1, V1_3); // fresh right now
        _recall(v13, 0, makerPk, REASON, STOP);
        _recall(v13, 2, operatorPk, REASON, STOP);
        vm.expectRevert(MachineWallet.ReleaseRecalled.selector);
        _pay(R1, 1e6);
    }

    function test_severityOneDoesNotBlock() public {
        _recall(v13, 0, makerPk, REASON, ADVISORY);
        _recall(v13, 1, auditorPk, REASON, ADVISORY);
        assertTrue(releases.getRelease(v13).recalled);
        assertFalse(releases.isBlockedByRecall(v13));
        _pay(R1, 1e6);
        _attest(R1, V1_3); // still attestable
    }

    function test_recalledReleaseCannotBeReapproved() public {
        uint256 v14 = _propose(V1_4, _manifest(V1_4));
        _approve(v14, 0, makerPk);
        _approve(v14, 1, auditorPk);
        releases.activateRelease(v14);
        _recall(v14, 0, makerPk, REASON, STOP);
        _recall(v14, 1, auditorPk, REASON, STOP);
        vm.expectRevert(ReleaseRegistry.RecalledForever.selector);
        _approve(v14, 2, operatorPk);
        vm.expectRevert(ReleaseRegistry.RecalledForever.selector);
        releases.activateRelease(v14);
        vm.expectRevert(ReleaseRegistry.RecalledForever.selector);
        _recall(v14, 2, operatorPk, REASON, STOP);
    }

    function test_attestingRecalledReleaseReverts() public {
        _recall(v13, 0, makerPk, REASON, STOP);
        _recall(v13, 1, auditorPk, REASON, STOP);
        bytes32 ch = attestation.requestChallenge(R1);
        bytes memory mpk = _machinePk(R1);
        vm.expectRevert(Attestation.ReleaseRecalled.selector);
        attestation.submitAttestation(R1, V1_3, _manifest(V1_3), ch, mpk, _sig(mpk, _attestMsg(R1, V1_3, ch)));
    }

    function test_attestingNewerApprovedReleaseRestoresPayments() public {
        _recall(v13, 0, makerPk, REASON, STOP);
        _recall(v13, 1, auditorPk, REASON, STOP);
        vm.expectRevert(MachineWallet.ReleaseRecalled.selector);
        _pay(R1, 1e6);
        _approvedRelease(V1_4);
        _attest(R1, V1_4);
        _attest(PROVIDER, V1_4); // the provider ran v1.3 too: it is untrusted until it re-attests
        _pay(R1, 1e6);
        assertEq(wallet.balanceOf(R1), 199e6);
    }

    /// an OLDER approved release stays below the recall floor: attesting it does not restore payments
    function test_attestingOlderReleaseDoesNotRestore() public {
        // v1.1 approved first, then v1.3 (setUp approved v1.3 already, so use a fresh class order: v1.3 -> v1.4 -> recall v1.4)
        uint256 v14 = _approvedRelease(V1_4);
        _attest(R1, V1_4);
        _recall(v14, 0, makerPk, REASON, STOP);
        _recall(v14, 2, operatorPk, REASON, STOP);
        // v1.3 is still approved and not itself recalled, but it is older than the recalled v1.4
        assertFalse(releases.isBlockedByRecall(v13));
        bytes32 ch = attestation.requestChallenge(R1);
        bytes memory mpk = _machinePk(R1);
        vm.expectRevert(Attestation.ReleaseRecalled.selector);
        attestation.submitAttestation(R1, V1_3, _manifest(V1_3), ch, mpk, _sig(mpk, _attestMsg(R1, V1_3, ch)));
        vm.expectRevert(MachineWallet.ReleaseRecalled.selector);
        _pay(R1, 1e6);
    }

    function test_recalledProviderIsNotTrusted() public {
        bytes32 r2 = keccak256("robot-2");
        _approvedRelease(V1_4);
        _registerMachine(r2);
        _attest(r2, V1_4);
        _setPolicy(r2, DAILY_CAP, _categories());
        _fund(r2, 10e6);
        _recall(v13, 0, makerPk, REASON, STOP);
        _recall(v13, 1, auditorPk, REASON, STOP);
        // payer on v1.4 is fine; the provider is still on recalled v1.3
        vm.expectRevert(abi.encodeWithSelector(MachineWallet.ProviderNotTrusted.selector, uint8(5)));
        _pay(r2, 1e6);
    }
}
