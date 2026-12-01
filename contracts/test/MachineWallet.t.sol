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
        _healthyProvider();
        _healthyMachine(R1);
    }

    function test_healthyMachinePaysIntoEscrow() public {
        bytes32 pid = _pay(R1, 10e6);
        assertEq(wallet.balanceOf(R1), 190e6);
        MachineWallet.Payment memory p = wallet.getPayment(pid);
        assertEq(p.amount, 10e6);
        assertEq(p.status, wallet.ESCROWED());
        assertEq(pid, keccak256(abi.encode(R1, PROVIDER, nextNonce - 1)));
        assertEq(wallet.balanceOf(PROVIDER), 0, "held until the receipt");
    }

    // ----- each of the five payer checks fails alone -----

    function test_check1_noMakerCredential() public {
        bytes32 ghost = keccak256("unregistered-robot");
        vm.expectRevert(MachineWallet.NoMakerCredential.selector);
        _pay(ghost, 1e6);
    }

    function test_check2_staleAttestation() public {
        uint64 fresh = attestation.lastFreshAt(R1);
        vm.warp(block.timestamp + FRESHNESS + 1);
        _attest(PROVIDER, V1_3); // provider stays fresh: only the payer is stale
        vm.expectRevert(abi.encodeWithSelector(MachineWallet.AttestationStale.selector, fresh));
        _pay(R1, 1e6);
    }

    function test_check3_firmwareNoLongerApproved() public {
        _revoke(releaseId, 1, auditorPk);
        _revoke(releaseId, 2, operatorPk);
        vm.expectRevert(abi.encodeWithSelector(MachineWallet.FirmwareNotApproved.selector, V1_3));
        _pay(R1, 1e6);
    }

    function test_check4_noPolicy() public {
        bytes32 r2 = keccak256("robot-2");
        _registerMachine(r2);
        _attest(r2, V1_3);
        vm.expectRevert(MachineWallet.NoPolicy.selector);
        _pay(r2, 1e6);
    }

    function test_check5_revoked() public {
        _revokeMachine(R1);
        vm.expectRevert(MachineWallet.MachineRevoked.selector);
        _pay(R1, 1e6);
    }

    // ----- policy, cap, signature -----

    function test_categoryNotInPolicyFails() public {
        vm.expectRevert(abi.encodeWithSelector(MachineWallet.CategoryNotAllowed.selector, CHARGING));
        _payTo(R1, PROVIDER, CHARGING, 1e6);
    }

    function test_newPolicyDropsOldCategories() public {
        bytes32[] memory only = new bytes32[](1);
        only[0] = CHARGING;
        _setPolicy(R1, DAILY_CAP, only);
        vm.expectRevert(abi.encodeWithSelector(MachineWallet.CategoryNotAllowed.selector, COMPUTE));
        _pay(R1, 1e6);
    }

    function test_overCapRefused() public {
        _pay(R1, 40e6);
        vm.expectRevert(abi.encodeWithSelector(MachineWallet.OverDailyCap.selector, 40e6, 11e6, DAILY_CAP));
        _pay(R1, 11e6);
    }

    /// fuzz: many payments in one day never exceed the cap (escrowed amounts count)
    function testFuzz_capHoldsAcrossManyPayments(uint8 count, uint32 seed) public {
        count = uint8(bound(count, 1, 30));
        uint256 spent;
        for (uint256 i = 0; i < count; i++) {
            uint256 amt = bound(uint256(keccak256(abi.encode(seed, i))), 1, 20e6);
            if (spent + amt > DAILY_CAP) {
                vm.expectRevert(abi.encodeWithSelector(MachineWallet.OverDailyCap.selector, spent, amt, DAILY_CAP));
                _pay(R1, amt);
            } else {
                bytes32 pid = _pay(R1, amt);
                if (i % 2 == 0) _confirm(pid, PROVIDER, keccak256("r"));
                spent += amt;
            }
            assertLe(wallet.spentOnDay(R1, block.timestamp / 1 days), DAILY_CAP);
        }
        assertEq(wallet.balanceOf(R1), 200e6 - spent);
    }

    function test_capResetsNextDay() public {
        _pay(R1, 50e6);
        vm.expectRevert(abi.encodeWithSelector(MachineWallet.OverDailyCap.selector, 50e6, 1e6, DAILY_CAP));
        _pay(R1, 1e6);
        vm.warp((block.timestamp / 1 days + 1) * 1 days + 60); // next UTC day
        _attest(R1, V1_3); // stay fresh
        _attest(PROVIDER, V1_3);
        _pay(R1, 50e6);
        assertEq(wallet.balanceOf(R1), 100e6);
    }

    function test_insufficientBalance() public {
        bytes32 r2 = keccak256("robot-2");
        _registerMachine(r2);
        _attest(r2, V1_3);
        _setPolicy(r2, DAILY_CAP, _categories());
        _fund(r2, 5e6);
        vm.expectRevert(abi.encodeWithSelector(MachineWallet.InsufficientBalance.selector, 5e6, 6e6));
        _pay(r2, 6e6);
    }

    function _payMsg(uint256 nonce, uint256 d) internal view returns (bytes memory) {
        return abi.encode(
            DOMAIN, block.chainid, address(wallet), T_PAY_SERVICE, R1, PROVIDER, COMPUTE, V1_3, _manifest(V1_3), uint256(1e6), nonce, d
        );
    }

    function test_paymentNeedsMachineSignature() public {
        uint256 d = _deadline();
        bytes memory m = _payMsg(1000, d);
        bytes memory mpk = _machinePk(R1);
        bytes32 man = _manifest(V1_3);
        vm.expectRevert(PQAuth.InvalidPQSignature.selector);
        wallet.payService(R1, PROVIDER, COMPUTE, V1_3, man, 1e6, 1000, d, mpk, _sig(attackerPk, m));
    }

    function test_paymentNonceSingleUse() public {
        uint256 d = _deadline();
        bytes memory mpk = _machinePk(R1);
        bytes memory m = _payMsg(999, d);
        bytes32 man = _manifest(V1_3);
        wallet.payService(R1, PROVIDER, COMPUTE, V1_3, man, 1e6, 999, d, mpk, _sig(mpk, m));
        vm.expectRevert(abi.encodeWithSelector(PQAuth.NonceUsed.selector, keccak256(mpk), 999));
        wallet.payService(R1, PROVIDER, COMPUTE, V1_3, man, 1e6, 999, d, mpk, _sig(mpk, m));
    }

    // ----- payments are bound to the software the machine RUNS -----

    function test_runningDifferentVersionThanAttestedFails() public {
        _approvedRelease(V1_4);
        bytes32 m14 = _manifest(V1_4);
        vm.expectRevert(abi.encodeWithSelector(MachineWallet.FirmwareMismatch.selector, V1_4, V1_3));
        _payRunning(R1, V1_4, m14, 1e6);
    }

    function test_runningDifferentBuildSameVersionFails() public {
        bytes32 evil = keccak256("tampered build of v1.3");
        vm.expectRevert(abi.encodeWithSelector(MachineWallet.FirmwareMismatch.selector, V1_3, V1_3));
        _payRunning(R1, V1_3, evil, 1e6);
    }

    function test_reattestAfterApprovedUpdateResumesPayments() public {
        _approvedRelease(V1_4);
        _attest(R1, V1_4);
        _pay(R1, 1e6);
        assertEq(wallet.balanceOf(R1), 199e6);
    }

    function test_policyNeedsOperator() public {
        uint256 d = _deadline();
        bytes32[] memory c = _categories();
        uint256[] memory big = new uint256[](1);
        big[0] = 1e12;
        bytes32[] memory none = new bytes32[](0);
        bytes memory m = _policyMsg(R1, c, big, big, none, 1, d);
        vm.expectRevert(PQAuth.WrongKeyHash.selector);
        wallet.setPolicy(R1, c, big, big, none, makerPk, 1, d, _sig(makerPk, m));
    }
}
