// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {BrontBase} from "./utils/BrontBase.sol";
import {MachineWallet} from "../src/MachineWallet.sol";
import {PQAuth} from "../src/PQAuth.sol";

contract MachineWalletTest is BrontBase {
    bytes32 constant R1 = keccak256("robot-1");
    uint256 releaseId;

    function setUp() public override {
        super.setUp();
        releaseId = _approvedRelease(V1_3);
        _healthyMachine(R1);
    }

    function test_healthyMachinePays() public {
        _pay(R1, charger, 10e6);
        assertEq(token.balanceOf(charger), 10e6);
        assertEq(wallet.balanceOf(R1), 190e6);
    }

    // ----- each of the five checks fails alone -----

    function test_check1_noMakerCredential() public {
        bytes32 ghost = keccak256("unregistered-robot");
        vm.expectRevert(MachineWallet.NoMakerCredential.selector);
        _pay(ghost, charger, 1e6);
    }

    function test_check2_staleAttestation() public {
        uint64 fresh = attestation.lastFreshAt(R1);
        vm.warp(block.timestamp + FRESHNESS + 1);
        vm.expectRevert(abi.encodeWithSelector(MachineWallet.AttestationStale.selector, fresh));
        _pay(R1, charger, 1e6);
    }

    function test_check3_firmwareNoLongerApproved() public {
        _revoke(releaseId, 1, auditorPk);
        _revoke(releaseId, 2, operatorPk);
        vm.expectRevert(abi.encodeWithSelector(MachineWallet.FirmwareNotApproved.selector, V1_3));
        _pay(R1, charger, 1e6);
    }

    function test_check4_noPolicy() public {
        bytes32 r2 = keccak256("robot-2");
        _registerMachine(r2);
        _attest(r2, V1_3);
        vm.expectRevert(MachineWallet.NoPolicy.selector);
        _pay(r2, charger, 1e6);
    }

    function test_check5_revoked() public {
        _revokeMachine(R1);
        vm.expectRevert(MachineWallet.MachineRevoked.selector);
        _pay(R1, charger, 1e6);
    }

    // ----- policy, cap, signature -----

    function test_unapprovedPayeeFails() public {
        address other = makeAddr("unknown-shop");
        vm.expectRevert(abi.encodeWithSelector(MachineWallet.PayeeNotApproved.selector, other));
        _pay(R1, other, 1e6);
    }

    function test_newPolicyDropsOldPayees() public {
        address[] memory none = new address[](0);
        _setPolicy(R1, DAILY_CAP, none);
        vm.expectRevert(abi.encodeWithSelector(MachineWallet.PayeeNotApproved.selector, charger));
        _pay(R1, charger, 1e6);
    }

    function test_overCapRefused() public {
        _pay(R1, charger, 40e6);
        vm.expectRevert(abi.encodeWithSelector(MachineWallet.OverDailyCap.selector, 40e6, 11e6, DAILY_CAP));
        _pay(R1, charger, 11e6);
    }

    /// fuzz: many payments in one day never exceed the cap
    function testFuzz_capHoldsAcrossManyPayments(uint8 count, uint32 seed) public {
        count = uint8(bound(count, 1, 30));
        uint256 spent;
        for (uint256 i = 0; i < count; i++) {
            uint256 amt = bound(uint256(keccak256(abi.encode(seed, i))), 1, 20e6);
            if (spent + amt > DAILY_CAP) {
                vm.expectRevert(abi.encodeWithSelector(MachineWallet.OverDailyCap.selector, spent, amt, DAILY_CAP));
                _pay(R1, charger, amt);
            } else {
                _pay(R1, charger, amt);
                spent += amt;
            }
            assertLe(wallet.spentOnDay(R1, block.timestamp / 1 days), DAILY_CAP);
        }
        assertEq(token.balanceOf(charger), spent);
    }

    function test_capResetsNextDay() public {
        _pay(R1, charger, 50e6);
        vm.expectRevert(abi.encodeWithSelector(MachineWallet.OverDailyCap.selector, 50e6, 1e6, DAILY_CAP));
        _pay(R1, charger, 1e6);
        vm.warp((block.timestamp / 1 days + 1) * 1 days + 60); // next UTC day
        _attest(R1, V1_3); // stay fresh
        _pay(R1, charger, 50e6);
        assertEq(token.balanceOf(charger), 100e6);
    }

    function test_insufficientBalance() public {
        bytes32 r2 = keccak256("robot-2");
        _registerMachine(r2);
        _attest(r2, V1_3);
        _setPolicy(r2, DAILY_CAP, _payees());
        _fund(r2, 5e6);
        vm.expectRevert(abi.encodeWithSelector(MachineWallet.InsufficientBalance.selector, 5e6, 6e6));
        _pay(r2, charger, 6e6);
    }

    function _payMsg(uint256 nonce, uint256 d) internal view returns (bytes memory) {
        return abi.encode(
            DOMAIN, block.chainid, address(wallet), T_PAY_SERVICE, R1, V1_3, _manifest(V1_3), charger, uint256(1e6), nonce, d
        );
    }

    function test_paymentNeedsMachineSignature() public {
        uint256 d = _deadline();
        bytes memory m = _payMsg(1, d);
        bytes memory mpk = _machinePk(R1);
        bytes32 man = _manifest(V1_3);
        vm.expectRevert(PQAuth.InvalidPQSignature.selector);
        wallet.payService(R1, V1_3, man, charger, 1e6, 1, d, mpk, _sig(attackerPk, m));
    }

    function test_paymentNonceSingleUse() public {
        uint256 d = _deadline();
        bytes memory mpk = _machinePk(R1);
        bytes memory m = _payMsg(99, d);
        bytes32 man = _manifest(V1_3);
        wallet.payService(R1, V1_3, man, charger, 1e6, 99, d, mpk, _sig(mpk, m));
        vm.expectRevert(abi.encodeWithSelector(PQAuth.NonceUsed.selector, keccak256(mpk), 99));
        wallet.payService(R1, V1_3, man, charger, 1e6, 99, d, mpk, _sig(mpk, m));
    }

    // ----- v2: payments are bound to the software the machine RUNS -----

    /// Machine attested v1.3, then (silently) switched to v1.4 — even an APPROVED v1.4 must re-attest first.
    function test_runningDifferentVersionThanAttestedFails() public {
        _approvedRelease(V1_4);
        bytes32 m14 = _manifest(V1_4);
        vm.expectRevert(abi.encodeWithSelector(MachineWallet.FirmwareMismatch.selector, V1_4, V1_3));
        _payRunning(R1, V1_4, m14, charger, 1e6);
    }

    /// Same version number, different build (manifest hash) — an unapproved artifact cannot pay.
    function test_runningDifferentBuildSameVersionFails() public {
        bytes32 evil = keccak256("tampered build of v1.3");
        vm.expectRevert(abi.encodeWithSelector(MachineWallet.FirmwareMismatch.selector, V1_3, V1_3));
        _payRunning(R1, V1_3, evil, charger, 1e6);
    }

    function test_reattestAfterApprovedUpdateResumesPayments() public {
        _approvedRelease(V1_4);
        _attest(R1, V1_4);
        _pay(R1, charger, 1e6);
        assertEq(token.balanceOf(charger), 1e6);
    }

    function test_policyNeedsOperator() public {
        uint256 d = _deadline();
        address[] memory p = _payees();
        bytes memory m =
            abi.encode(DOMAIN, block.chainid, address(wallet), wallet.SET_POLICY_TYPEHASH(), R1, uint256(1e12), p, uint256(1), d);
        vm.expectRevert(PQAuth.WrongKeyHash.selector);
        wallet.setPolicy(R1, 1e12, p, makerPk, 1, d, _sig(makerPk, m));
    }
}
