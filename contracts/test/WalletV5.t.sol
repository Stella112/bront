// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {BrontBase} from "./utils/BrontBase.sol";
import {MachineWallet} from "../src/MachineWallet.sol";
import {PQAuth} from "../src/PQAuth.sol";
import {IERC20} from "../src/interfaces/IERC20.sol";

/// v5 — (a) receipts are held for a dispute window; the payer can dispute and the operator decides;
///      (b) a machine that makes more payments per hour than its limit is frozen until the operator unfreezes it.
contract WalletV5Test is BrontBase {
    bytes32 constant R1 = keccak256("robot-1");
    bytes32 constant RESULT = keccak256("sha256 of the job payload");
    bytes32 constant WRONG_RESULT = keccak256("not what the payer received");
    uint64 constant DISPUTE_WINDOW = 10;
    uint32 constant MAX_PER_HOUR = 3;

    bytes32 constant T_DISPUTE = keccak256("Dispute(bytes32 paymentId,bytes32 reasonHash,uint256 nonce,uint256 deadline)");
    bytes32 constant T_RESOLVE = keccak256("ResolveDispute(bytes32 paymentId,bool payProvider,uint256 nonce,uint256 deadline)");
    bytes32 constant T_VELOCITY = keccak256("SetVelocity(bytes32 machineId,uint32 maxPaymentsPerHour,uint256 nonce,uint256 deadline)");
    bytes32 constant T_UNFREEZE = keccak256("Unfreeze(bytes32 machineId,uint256 nonce,uint256 deadline)");

    function setUp() public override {
        super.setUp();
        wallet = new MachineWallet(
            IERC20(address(token)), releases, fleet, attestation, hwKeys, FRESHNESS, RECEIPT_WINDOW, DISPUTE_WINDOW, MAX_PER_HOUR
        );
        _approvedRelease(V1_3);
        _healthyProvider();
        _healthyMachine(R1);
    }

    // ----- helpers -----

    function _dispute(bytes32 pid, bytes memory presentPk, bytes memory signPk) internal {
        uint256 n = _nonce();
        uint256 d = _deadline();
        bytes memory m = abi.encode(DOMAIN, block.chainid, address(wallet), T_DISPUTE, pid, WRONG_RESULT, n, d);
        wallet.dispute(pid, WRONG_RESULT, n, d, presentPk, _sig(signPk, m));
    }

    function _resolve(bytes32 pid, bool payProvider, bytes memory signPk) internal {
        uint256 n = _nonce();
        uint256 d = _deadline();
        bytes memory m = abi.encode(DOMAIN, block.chainid, address(wallet), T_RESOLVE, pid, payProvider, n, d);
        wallet.resolveDispute(pid, payProvider, n, d, operatorPk, _sig(signPk, m));
    }

    function _setVelocity(bytes32 id, uint32 max) internal {
        uint256 n = _nonce();
        uint256 d = _deadline();
        bytes memory m = abi.encode(DOMAIN, block.chainid, address(wallet), T_VELOCITY, id, max, n, d);
        wallet.setVelocity(id, max, n, d, operatorPk, _sig(operatorPk, m));
    }

    function _unfreeze(bytes32 id, bytes memory signPk) internal {
        uint256 n = _nonce();
        uint256 d = _deadline();
        bytes memory m = abi.encode(DOMAIN, block.chainid, address(wallet), T_UNFREEZE, id, n, d);
        wallet.unfreeze(id, n, d, operatorPk, _sig(signPk, m));
    }

    function _confirmed() internal returns (bytes32 pid) {
        pid = _pay(R1, 10e6);
        _confirm(pid, PROVIDER, RESULT);
    }

    // ----- (a) dispute window -----

    function test_receiptIsHeldForTheDisputeWindow() public {
        bytes32 pid = _confirmed();
        MachineWallet.Payment memory p = wallet.getPayment(pid);
        assertEq(p.status, wallet.CONFIRMED());
        assertEq(p.resultHash, RESULT);
        assertEq(p.confirmedBlock, block.number);
        assertEq(wallet.balanceOf(PROVIDER), 0);
    }

    function test_finalizeInsideWindowReverts() public {
        bytes32 pid = _confirmed();
        uint64 until = uint64(block.number) + DISPUTE_WINDOW;
        vm.roll(block.number + DISPUTE_WINDOW); // last block of the window: still open
        vm.expectRevert(abi.encodeWithSelector(MachineWallet.DisputeWindowOpen.selector, until));
        wallet.finalize(pid);
    }

    function test_finalizeAfterWindowPaysProviderOnce() public {
        bytes32 pid = _confirmed();
        vm.roll(block.number + DISPUTE_WINDOW + 1);
        wallet.finalize(pid);
        assertEq(wallet.getPayment(pid).status, wallet.RELEASED());
        assertEq(wallet.balanceOf(PROVIDER), 10e6);
        vm.expectRevert(abi.encodeWithSelector(MachineWallet.PaymentNotConfirmed.selector, uint8(2)));
        wallet.finalize(pid);
        assertEq(wallet.balanceOf(PROVIDER), 10e6);
    }

    function test_finalizeEscrowedPaymentReverts() public {
        bytes32 pid = _pay(R1, 10e6);
        vm.expectRevert(abi.encodeWithSelector(MachineWallet.PaymentNotConfirmed.selector, uint8(1)));
        wallet.finalize(pid);
    }

    function test_payerDisputesThenFinalizeIsBlocked() public {
        bytes32 pid = _confirmed();
        _dispute(pid, _machinePk(R1), _machinePk(R1));
        assertEq(wallet.getPayment(pid).status, wallet.DISPUTED());
        vm.roll(block.number + DISPUTE_WINDOW + 1);
        vm.expectRevert(abi.encodeWithSelector(MachineWallet.PaymentNotConfirmed.selector, uint8(5)));
        wallet.finalize(pid);
        assertEq(wallet.balanceOf(PROVIDER), 0);
    }

    function test_disputeAfterWindowReverts() public {
        bytes32 pid = _confirmed();
        uint64 until = uint64(block.number) + DISPUTE_WINDOW;
        vm.roll(block.number + DISPUTE_WINDOW + 1);
        bytes memory mpk = _machinePk(R1);
        vm.expectRevert(abi.encodeWithSelector(MachineWallet.DisputeWindowClosed.selector, until));
        _dispute(pid, mpk, mpk);
    }

    function test_disputeBeforeReceiptReverts() public {
        bytes32 pid = _pay(R1, 10e6);
        bytes memory mpk = _machinePk(R1);
        vm.expectRevert(abi.encodeWithSelector(MachineWallet.PaymentNotConfirmed.selector, uint8(1)));
        _dispute(pid, mpk, mpk);
    }

    function test_onlyThePayerCanDispute() public {
        bytes32 pid = _confirmed();
        bytes memory ppk = _machinePk(PROVIDER);
        bytes memory mpk = _machinePk(R1);
        vm.expectRevert(PQAuth.WrongKeyHash.selector);
        _dispute(pid, ppk, ppk);
        vm.expectRevert(PQAuth.InvalidPQSignature.selector);
        _dispute(pid, mpk, attackerPk);
    }

    function test_doubleDisputeReverts() public {
        bytes32 pid = _confirmed();
        bytes memory mpk = _machinePk(R1);
        _dispute(pid, mpk, mpk);
        vm.expectRevert(abi.encodeWithSelector(MachineWallet.PaymentNotConfirmed.selector, uint8(5)));
        _dispute(pid, mpk, mpk);
    }

    function test_operatorRefundsPayer() public {
        bytes32 pid = _confirmed();
        _dispute(pid, _machinePk(R1), _machinePk(R1));
        _resolve(pid, false, operatorPk);
        assertEq(wallet.getPayment(pid).status, wallet.REFUNDED());
        assertEq(wallet.balanceOf(R1), 200e6);
        assertEq(wallet.balanceOf(PROVIDER), 0);
    }

    function test_operatorPaysProvider() public {
        bytes32 pid = _confirmed();
        _dispute(pid, _machinePk(R1), _machinePk(R1));
        _resolve(pid, true, operatorPk);
        assertEq(wallet.getPayment(pid).status, wallet.RELEASED());
        assertEq(wallet.balanceOf(PROVIDER), 10e6);
        assertEq(wallet.balanceOf(R1), 190e6);
    }

    function test_resolveOnceOnly() public {
        bytes32 pid = _confirmed();
        _dispute(pid, _machinePk(R1), _machinePk(R1));
        _resolve(pid, false, operatorPk);
        vm.expectRevert(abi.encodeWithSelector(MachineWallet.PaymentNotDisputed.selector, uint8(6)));
        _resolve(pid, true, operatorPk);
    }

    function test_resolveByNonOperatorReverts() public {
        bytes32 pid = _confirmed();
        _dispute(pid, _machinePk(R1), _machinePk(R1));
        vm.expectRevert(PQAuth.InvalidPQSignature.selector);
        _resolve(pid, true, attackerPk);
    }

    function test_resolveUndisputedReverts() public {
        bytes32 pid = _confirmed();
        vm.expectRevert(abi.encodeWithSelector(MachineWallet.PaymentNotDisputed.selector, uint8(4)));
        _resolve(pid, false, operatorPk);
    }

    function test_reclaimStillWorksWithoutReceipt() public {
        bytes32 pid = _pay(R1, 10e6);
        vm.roll(block.number + RECEIPT_WINDOW + 1);
        _reclaim(pid, R1);
        assertEq(wallet.getPayment(pid).status, wallet.RECLAIMED());
        assertEq(wallet.balanceOf(R1), 200e6);
    }

    // ----- (b) velocity freeze -----

    function test_overLimitPaymentFreezesInsteadOfPaying() public {
        for (uint256 i = 0; i < MAX_PER_HOUR; i++) _pay(R1, 1e6);
        assertEq(wallet.balanceOf(R1), 197e6);
        bytes32 pid = _pay(R1, 1e6); // the fourth this hour: not made, machine frozen, tx does NOT revert
        assertEq(pid, bytes32(0));
        assertTrue(wallet.frozen(R1));
        assertEq(wallet.balanceOf(R1), 197e6);
        vm.expectRevert(MachineWallet.MachineFrozen.selector);
        _pay(R1, 1e6);
    }

    function test_frozenMachineCannotWithdraw() public {
        for (uint256 i = 0; i <= MAX_PER_HOUR; i++) _pay(R1, 1e6);
        vm.expectRevert(MachineWallet.MachineFrozen.selector);
        _withdraw(R1, address(0xBEEF), 1e6);
    }

    function test_operatorUnfreezes() public {
        for (uint256 i = 0; i <= MAX_PER_HOUR; i++) _pay(R1, 1e6);
        _unfreeze(R1, operatorPk);
        assertFalse(wallet.frozen(R1));
        bytes32 pid = _pay(R1, 1e6);
        assertTrue(pid != bytes32(0));
    }

    function test_unfreezeByNonOperatorReverts() public {
        for (uint256 i = 0; i <= MAX_PER_HOUR; i++) _pay(R1, 1e6);
        vm.expectRevert(PQAuth.InvalidPQSignature.selector);
        _unfreeze(R1, attackerPk);
        assertTrue(wallet.frozen(R1));
    }

    function test_unfreezeWhenNotFrozenReverts() public {
        vm.expectRevert(MachineWallet.NotFrozen.selector);
        _unfreeze(R1, operatorPk);
    }

    function test_limitResetsNextHour() public {
        for (uint256 i = 0; i < MAX_PER_HOUR; i++) _pay(R1, 1e6);
        vm.warp(block.timestamp + 1 hours);
        _attest(R1, V1_3);
        _attest(PROVIDER, V1_3);
        bytes32 pid = _pay(R1, 1e6);
        assertTrue(pid != bytes32(0));
        assertFalse(wallet.frozen(R1));
    }

    function test_operatorSetsTighterLimit() public {
        _setVelocity(R1, 1);
        assertEq(wallet.maxPaymentsPerHour(R1), 1);
        _pay(R1, 1e6);
        assertEq(_pay(R1, 1e6), bytes32(0));
        assertTrue(wallet.frozen(R1));
    }

    function test_setVelocityByNonOperatorReverts() public {
        uint256 n = _nonce();
        uint256 d = _deadline();
        bytes memory m = abi.encode(DOMAIN, block.chainid, address(wallet), T_VELOCITY, R1, uint32(100), n, d);
        bytes memory bad = _sig(attackerPk, m);
        vm.expectRevert(PQAuth.InvalidPQSignature.selector);
        wallet.setVelocity(R1, 100, n, d, operatorPk, bad);
    }

    function test_defaultZeroMeansNoLimit() public {
        // the shared BrontBase wallet is built with limit 0 / dispute window 0 (v4 behaviour): no freeze, instant release
        MachineWallet v4like = new MachineWallet(IERC20(address(token)), releases, fleet, attestation, hwKeys, FRESHNESS, RECEIPT_WINDOW, 0, 0);
        assertEq(v4like.maxPaymentsPerHour(R1), 0);
        assertEq(v4like.disputeWindow(), 0);
    }
}
