// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {BrontBase} from "./utils/BrontBase.sol";
import {MachineWallet} from "../src/MachineWallet.sol";
import {PQAuth} from "../src/PQAuth.sol";

/// Change order 9.4 — spending categories (daily cap + per-payment max each), approved providers, operator override.
contract PolicyTest is BrontBase {
    bytes32 constant R1 = keccak256("robot-1");
    bytes32 constant CHARGER = keccak256("charger-1");
    bytes32 constant PROVIDER_B = keccak256("provider-b");

    function setUp() public override {
        super.setUp();
        _approvedRelease(V1_3);
        _healthyProvider(); // PROVIDER, COMPUTE
        _registerProvider(CHARGER, CHARGING);
        _attest(CHARGER, V1_3);
        _registerProvider(PROVIDER_B, COMPUTE);
        _attest(PROVIDER_B, V1_3);
        _registerMachine(R1);
        _attest(R1, V1_3);
        _fund(R1, 500e6);
        bytes32[] memory c = new bytes32[](2);
        c[0] = COMPUTE;
        c[1] = CHARGING;
        uint256[] memory caps = new uint256[](2);
        caps[0] = 30e6; // COMPUTE 30/day
        caps[1] = 20e6; // CHARGING 20/day
        uint256[] memory maxes = new uint256[](2);
        maxes[0] = 10e6; // COMPUTE max 10 per payment
        maxes[1] = 20e6;
        _setPolicyFull(R1, c, caps, maxes, new bytes32[](0));
    }

    function test_eachCategoryCappedSeparately() public {
        _payTo(R1, PROVIDER, COMPUTE, 10e6);
        _payTo(R1, PROVIDER, COMPUTE, 10e6);
        _payTo(R1, PROVIDER, COMPUTE, 10e6);
        vm.expectRevert(abi.encodeWithSelector(MachineWallet.OverDailyCap.selector, 30e6, 1e6, 30e6));
        _payTo(R1, PROVIDER, COMPUTE, 1e6);
        // CHARGING has its own budget, untouched by COMPUTE spend
        _payTo(R1, CHARGER, CHARGING, 20e6);
        vm.expectRevert(abi.encodeWithSelector(MachineWallet.OverDailyCap.selector, 20e6, 1e6, 20e6));
        _payTo(R1, CHARGER, CHARGING, 1e6);
        assertEq(wallet.spentOnDay(R1, block.timestamp / 1 days), 50e6);
    }

    function test_perTxMaxHolds() public {
        vm.expectRevert(abi.encodeWithSelector(MachineWallet.OverPerTxMax.selector, 11e6, 10e6));
        _payTo(R1, PROVIDER, COMPUTE, 11e6);
        _payTo(R1, PROVIDER, COMPUTE, 10e6);
    }

    function test_policyLengthMismatch() public {
        bytes32[] memory c = new bytes32[](2);
        uint256[] memory one = new uint256[](1);
        uint256 n = _nonce();
        uint256 d = _deadline();
        bytes32[] memory none = new bytes32[](0);
        bytes memory m = _policyMsg(R1, c, one, one, none, n, d);
        vm.expectRevert(MachineWallet.PolicyLengthMismatch.selector);
        wallet.setPolicy(R1, c, one, one, none, operatorPk, n, d, _sig(operatorPk, m));
    }

    function test_approvedProvidersOnly() public {
        bytes32[] memory c = new bytes32[](1);
        c[0] = COMPUTE;
        uint256[] memory caps = new uint256[](1);
        caps[0] = 30e6;
        bytes32[] memory prov = new bytes32[](1);
        prov[0] = PROVIDER;
        _setPolicyFull(R1, c, caps, caps, prov);
        assertTrue(wallet.isProviderApproved(R1, PROVIDER));
        assertFalse(wallet.isProviderApproved(R1, PROVIDER_B));
        _payTo(R1, PROVIDER, COMPUTE, 1e6);
        // PROVIDER_B is a perfectly trusted COMPUTE provider, but not on this machine's approved list
        vm.expectRevert(abi.encodeWithSelector(MachineWallet.ProviderNotApproved.selector, PROVIDER_B));
        _payTo(R1, PROVIDER_B, COMPUTE, 1e6);
    }

    // ----- override -----

    function _args(uint256 amount) internal returns (MachineWallet.PayArgs memory a) {
        a = MachineWallet.PayArgs(R1, PROVIDER, COMPUTE, V1_3, _manifest(V1_3), amount, _nonce(), _deadline());
    }

    function _overridePay(MachineWallet.PayArgs memory a, uint256 expiresAt, bytes memory opPk, bytes memory opSigner) internal returns (bytes32) {
        bytes memory payMsg = _payMsgOf(a);
        bytes memory mpk = _machinePk(R1);
        bytes memory om = abi.encode(DOMAIN, block.chainid, address(wallet), T_OVERRIDE, R1, keccak256(payMsg), expiresAt);
        return wallet.payServiceWithOverride(a, mpk, _sig(mpk, payMsg), expiresAt, opPk, _sig(opSigner, om));
    }

    function test_overrideLetsOnePaymentExceedCaps() public {
        MachineWallet.PayArgs memory a = _args(25e6); // above the 10e6 per-payment max
        vm.expectRevert(abi.encodeWithSelector(MachineWallet.OverPerTxMax.selector, 25e6, 10e6));
        _payTo(R1, PROVIDER, COMPUTE, 25e6);
        bytes32 pid = _overridePay(a, block.timestamp + 600, operatorPk, operatorPk);
        assertEq(wallet.getPayment(pid).amount, 25e6);
        assertTrue(wallet.overrideUsed(keccak256(_payMsgOf(a))));
    }

    function test_payServiceMessageMatchesLocalEncoding() public {
        MachineWallet.PayArgs memory a = _args(1e6);
        assertEq(wallet.payServiceMessage(a), _payMsgOf(a));
    }

    function test_overrideWorksOnceOnly() public {
        MachineWallet.PayArgs memory a = _args(25e6);
        _overridePay(a, block.timestamp + 600, operatorPk, operatorPk);
        vm.expectRevert(MachineWallet.OverrideAlreadyUsed.selector);
        _overridePay(a, block.timestamp + 600, operatorPk, operatorPk);
    }

    function test_expiredOverrideReverts() public {
        MachineWallet.PayArgs memory a = _args(25e6);
        uint256 exp = block.timestamp + 60;
        vm.warp(exp + 1);
        _attest(R1, V1_3);
        _attest(PROVIDER, V1_3);
        a.deadline = _deadline();
        vm.expectRevert(abi.encodeWithSelector(MachineWallet.OverrideExpired.selector, exp));
        _overridePay(a, exp, operatorPk, operatorPk);
    }

    function test_overrideSignedByNonOperatorReverts() public {
        MachineWallet.PayArgs memory a = _args(25e6);
        // maker presents its own key: not the operator key
        vm.expectRevert(PQAuth.WrongKeyHash.selector);
        _overridePay(a, block.timestamp + 600, makerPk, makerPk);
        // operator key presented, signed by someone else
        vm.expectRevert(PQAuth.InvalidPQSignature.selector);
        _overridePay(a, block.timestamp + 600, operatorPk, attackerPk);
    }

    function test_overrideDoesNotSkipTrustChecks() public {
        _revokeMachine(R1);
        MachineWallet.PayArgs memory a = _args(25e6);
        vm.expectRevert(MachineWallet.MachineRevoked.selector);
        _overridePay(a, block.timestamp + 600, operatorPk, operatorPk);
    }
}
