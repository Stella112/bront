// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {BrontBase} from "./utils/BrontBase.sol";
import {MachineWallet} from "../src/MachineWallet.sol";
import {PQAuth} from "../src/PQAuth.sol";

/// Change order 9.2 — providers must be trusted machines too; payment is escrowed until the provider's receipt.
contract EscrowTest is BrontBase {
    bytes32 constant R1 = keccak256("robot-1");
    bytes32 constant RESULT = keccak256("sha256 of the job payload");
    uint256 v13;

    function setUp() public override {
        super.setUp();
        v13 = _approvedRelease(V1_3);
        _healthyProvider();
        _healthyMachine(R1);
    }

    function _reason(uint8 r) internal pure returns (bytes memory) {
        return abi.encodeWithSelector(MachineWallet.ProviderNotTrusted.selector, r);
    }

    // ----- each provider failure reason on its own -----

    function test_provider1_notRegistered() public {
        vm.expectRevert(_reason(1));
        _payTo(R1, keccak256("nobody"), COMPUTE, 1e6);
    }

    function test_provider1_consumerIsNotAProvider() public {
        bytes32 c = keccak256("consumer-2");
        _registerMachine(c);
        _attest(c, V1_3);
        vm.expectRevert(_reason(1));
        _payTo(R1, c, COMPUTE, 1e6);
    }

    function test_provider3_revoked() public {
        _revokeMachine(PROVIDER);
        vm.expectRevert(_reason(3));
        _pay(R1, 1e6);
    }

    function test_provider4_stale() public {
        vm.warp(block.timestamp + FRESHNESS + 1);
        _attest(R1, V1_3); // payer fresh, provider stale
        vm.expectRevert(_reason(4));
        _pay(R1, 1e6);
    }

    function test_provider4_neverAttested() public {
        bytes32 p2 = keccak256("provider-2");
        _registerProvider(p2, COMPUTE);
        vm.expectRevert(_reason(4));
        _payTo(R1, p2, COMPUTE, 1e6);
    }

    function test_provider5_firmwareRevoked() public {
        // approve v1.4, move the payer to it, then revoke v1.3 (the provider's release)
        _approvedRelease(V1_4);
        _attest(R1, V1_4);
        _revoke(v13, 1, auditorPk);
        _revoke(v13, 2, operatorPk);
        vm.expectRevert(_reason(5));
        _pay(R1, 1e6);
    }

    function test_provider6_wrongCategory() public {
        bytes32[] memory both = new bytes32[](2);
        both[0] = COMPUTE;
        both[1] = CHARGING;
        _setPolicy(R1, DAILY_CAP, both);
        vm.expectRevert(_reason(6));
        _payTo(R1, PROVIDER, CHARGING, 1e6);
    }

    function test_providerTrustView() public view {
        assertEq(wallet.providerTrust(PROVIDER, COMPUTE), 0);
        assertEq(wallet.providerTrust(PROVIDER, CHARGING), 6);
        assertEq(wallet.providerTrust(R1, COMPUTE), 1);
    }

    // ----- escrow: receipt, reclaim, exactly once -----

    function test_receiptReleasesEscrow() public {
        bytes32 pid = _pay(R1, 10e6);
        _confirm(pid, PROVIDER, RESULT);
        MachineWallet.Payment memory p = wallet.getPayment(pid);
        assertEq(p.status, wallet.RELEASED());
        assertEq(p.resultHash, RESULT);
        assertEq(p.units, 1);
        assertEq(wallet.balanceOf(PROVIDER), 10e6);
        assertEq(wallet.balanceOf(R1), 190e6);
    }

    function test_receiptFromWrongKeyReverts() public {
        bytes32 pid = _pay(R1, 10e6);
        // payer's key presented as provider
        vm.expectRevert(PQAuth.WrongKeyHash.selector);
        _confirmAs(pid, _machinePk(R1), _machinePk(R1), RESULT);
        // provider's key presented, signed by someone else
        vm.expectRevert(PQAuth.InvalidPQSignature.selector);
        _confirmAs(pid, _machinePk(PROVIDER), attackerPk, RESULT);
    }

    function test_doubleReleaseReverts() public {
        bytes32 pid = _pay(R1, 10e6);
        _confirm(pid, PROVIDER, RESULT);
        vm.expectRevert(abi.encodeWithSelector(MachineWallet.PaymentNotEscrowed.selector, uint8(2)));
        _confirm(pid, PROVIDER, RESULT);
        assertEq(wallet.balanceOf(PROVIDER), 10e6);
    }

    function test_reclaimBeforeWindowReverts() public {
        bytes32 pid = _pay(R1, 10e6);
        uint64 until = uint64(block.number) + RECEIPT_WINDOW;
        vm.roll(block.number + RECEIPT_WINDOW); // last block of the window: still open
        vm.expectRevert(abi.encodeWithSelector(MachineWallet.ReceiptWindowOpen.selector, until));
        _reclaim(pid, R1);
    }

    function test_reclaimAfterWindow() public {
        bytes32 pid = _pay(R1, 10e6);
        vm.roll(block.number + RECEIPT_WINDOW + 1);
        _reclaim(pid, R1);
        assertEq(wallet.balanceOf(R1), 200e6);
        assertEq(wallet.getPayment(pid).status, wallet.RECLAIMED());
    }

    function test_doubleReclaimReverts() public {
        bytes32 pid = _pay(R1, 10e6);
        vm.roll(block.number + RECEIPT_WINDOW + 1);
        _reclaim(pid, R1);
        vm.expectRevert(abi.encodeWithSelector(MachineWallet.PaymentNotEscrowed.selector, uint8(3)));
        _reclaim(pid, R1);
        assertEq(wallet.balanceOf(R1), 200e6);
    }

    function test_reclaimAfterReleaseReverts() public {
        bytes32 pid = _pay(R1, 10e6);
        _confirm(pid, PROVIDER, RESULT);
        vm.roll(block.number + RECEIPT_WINDOW + 1);
        vm.expectRevert(abi.encodeWithSelector(MachineWallet.PaymentNotEscrowed.selector, uint8(2)));
        _reclaim(pid, R1);
    }

    function test_releaseAfterReclaimReverts() public {
        bytes32 pid = _pay(R1, 10e6);
        vm.roll(block.number + RECEIPT_WINDOW + 1);
        _reclaim(pid, R1);
        vm.expectRevert(abi.encodeWithSelector(MachineWallet.PaymentNotEscrowed.selector, uint8(3)));
        _confirm(pid, PROVIDER, RESULT);
    }

    function test_onlyPayerReclaims() public {
        bytes32 pid = _pay(R1, 10e6);
        vm.roll(block.number + RECEIPT_WINDOW + 1);
        uint256 n = _nonce();
        uint256 d = _deadline();
        bytes memory ppk = _machinePk(PROVIDER);
        bytes memory m = abi.encode(DOMAIN, block.chainid, address(wallet), T_RECLAIM, pid, n, d);
        vm.expectRevert(PQAuth.WrongKeyHash.selector);
        wallet.reclaim(pid, n, d, ppk, _sig(ppk, m));
    }

    function test_unknownPayment() public {
        vm.expectRevert(MachineWallet.UnknownPayment.selector);
        _confirm(keccak256("nope"), PROVIDER, RESULT);
    }

    /// the daily cap counts escrowed amounts, and a reclaim does not give the cap back
    function test_capCountsEscrow() public {
        _pay(R1, 30e6); // escrowed, never confirmed
        vm.expectRevert(abi.encodeWithSelector(MachineWallet.OverDailyCap.selector, 30e6, 21e6, DAILY_CAP));
        _pay(R1, 21e6);
        _pay(R1, 20e6);
        assertEq(wallet.spentOnDay(R1, block.timestamp / 1 days), DAILY_CAP);
    }

    // ----- provider cash-out -----

    function test_providerWithdrawsEarnings() public {
        address payout = makeAddr("provider-payout");
        bytes32 pid = _pay(R1, 10e6);
        _confirm(pid, PROVIDER, RESULT);
        _withdraw(PROVIDER, payout, 10e6);
        assertEq(token.balanceOf(payout), 10e6);
        assertEq(wallet.balanceOf(PROVIDER), 0);
    }

    function test_withdrawNeedsMachineSignature() public {
        bytes32 pid = _pay(R1, 10e6);
        _confirm(pid, PROVIDER, RESULT);
        uint256 n = _nonce();
        uint256 d = _deadline();
        bytes memory ppk = _machinePk(PROVIDER);
        address thief = makeAddr("thief");
        bytes memory m = abi.encode(DOMAIN, block.chainid, address(wallet), T_WITHDRAW, PROVIDER, thief, uint256(10e6), n, d);
        vm.expectRevert(PQAuth.InvalidPQSignature.selector);
        wallet.withdraw(PROVIDER, thief, 10e6, n, d, ppk, _sig(attackerPk, m), operatorPk, _sig(operatorPk, m));
    }

    function test_withdrawMoreThanBalanceReverts() public {
        vm.expectRevert(abi.encodeWithSelector(MachineWallet.InsufficientBalance.selector, 0, 1));
        _withdraw(PROVIDER, address(this), 1);
    }

    function test_revokedMachineCannotWithdraw() public {
        _revokeMachine(R1);
        vm.expectRevert(MachineWallet.MachineRevoked.selector);
        _withdraw(R1, address(this), 1e6);
    }
}
