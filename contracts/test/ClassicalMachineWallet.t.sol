// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {BrontBase} from "./utils/BrontBase.sol";
import {ClassicalMachineWallet} from "../src/ClassicalMachineWallet.sol";
import {IERC20} from "../src/interfaces/IERC20.sol";
import {MachineWallet} from "../src/MachineWallet.sol";
import {PQAuth} from "../src/PQAuth.sol";

/// Side by side: a stolen classical key drains the DELIBERATELY WEAK control wallet, while the same key
/// cannot move funds out of BRONT's MachineWallet (no ML-DSA-87 signature, payee not approved).
contract ClassicalVsBrontTest is BrontBase {
    bytes32 constant R1 = keccak256("robot-1");
    address stolenKey = makeAddr("classical-key-owner"); // e.g. the relayer's EVM key, now in attacker hands
    address attacker = makeAddr("attacker-wallet");
    ClassicalMachineWallet weak;

    function setUp() public override {
        super.setUp();
        _approvedRelease(V1_3);
        _healthyMachine(R1); // 200 fUSD in BRONT for R1
        weak = new ClassicalMachineWallet(IERC20(address(token)), stolenKey);
        token.mint(address(weak), 200e6);
    }

    function test_stolenClassicalKeyDrainsClassicalWallet() public {
        vm.prank(stolenKey);
        weak.withdraw(attacker, 200e6);
        assertEq(token.balanceOf(attacker), 200e6, "classical wallet drained");
    }

    function test_classicalWalletRejectsOthers() public {
        vm.prank(attacker);
        vm.expectRevert(ClassicalMachineWallet.NotOwner.selector);
        weak.withdraw(attacker, 1);
    }

    function test_sameStolenKeyCannotDrainBront() public {
        // 1) try to add the attacker as payee with a forged operator signature
        address[] memory p = new address[](1);
        p[0] = attacker;
        uint256 d = _deadline();
        bytes memory m = abi.encode(DOMAIN, block.chainid, address(wallet), T_SET_POLICY, R1, uint256(1e12), p, uint256(1), d);
        bytes memory forged = _sig(attackerPk, m);
        vm.prank(stolenKey);
        vm.expectRevert(PQAuth.InvalidPQSignature.selector);
        wallet.setPolicy(R1, 1e12, p, operatorPk, 1, d, forged);
        // 2) try to pay the attacker directly
        vm.prank(stolenKey);
        vm.expectRevert(abi.encodeWithSelector(MachineWallet.PayeeNotApproved.selector, attacker));
        _pay(R1, attacker, 200e6);
        assertEq(token.balanceOf(attacker), 0, "BRONT funds untouched");
        assertEq(wallet.balanceOf(R1), 200e6);
    }
}
