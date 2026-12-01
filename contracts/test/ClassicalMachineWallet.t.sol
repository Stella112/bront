// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {BrontBase} from "./utils/BrontBase.sol";
import {ClassicalMachineWallet} from "../src/ClassicalMachineWallet.sol";
import {IERC20} from "../src/interfaces/IERC20.sol";
import {MachineWallet} from "../src/MachineWallet.sol";
import {PQAuth} from "../src/PQAuth.sol";

/// Side by side: a stolen classical key drains the DELIBERATELY WEAK control wallet, while the same key
/// cannot move funds out of BRONT's MachineWallet (no ML-DSA-87 signature, no trusted provider).
contract ClassicalVsBrontTest is BrontBase {
    bytes32 constant R1 = keccak256("robot-1");
    bytes32 constant ATTACKER_ID = keccak256("attacker-machine");
    address stolenKey = makeAddr("classical-key-owner"); // e.g. the relayer's EVM key, now in attacker hands
    address attacker = makeAddr("attacker-wallet");
    ClassicalMachineWallet weak;

    function setUp() public override {
        super.setUp();
        _approvedRelease(V1_3);
        _healthyProvider();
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
        // 1) try to widen the policy with a forged operator signature
        bytes32[] memory c = new bytes32[](1);
        c[0] = keccak256("ANYTHING");
        uint256 d = _deadline();
        uint256[] memory big = new uint256[](1);
        big[0] = 1e12;
        bytes32[] memory none = new bytes32[](0);
        bytes memory forged = _sig(attackerPk, _policyMsg(R1, c, big, big, none, 1, d));
        vm.prank(stolenKey);
        vm.expectRevert(PQAuth.InvalidPQSignature.selector);
        wallet.setPolicy(R1, c, big, big, none, operatorPk, 1, d, forged);
        // 2) try to pay an attacker-controlled "provider" that is not a registered, trusted provider
        vm.prank(stolenKey);
        vm.expectRevert(abi.encodeWithSelector(MachineWallet.ProviderNotTrusted.selector, uint8(1)));
        _payTo(R1, ATTACKER_ID, COMPUTE, 50e6);
        // 3) try to pay the real provider with a signature from a key that is not the machine's
        uint256 n = _nonce();
        bytes32 man = _manifest(V1_3);
        bytes memory pm = abi.encode(
            DOMAIN, block.chainid, address(wallet), T_PAY_SERVICE, R1, PROVIDER, COMPUTE, V1_3, man, uint256(50e6), n, d
        );
        bytes memory mpk = _machinePk(R1);
        bytes memory bad = _sig(attackerPk, pm);
        vm.prank(stolenKey);
        vm.expectRevert(PQAuth.InvalidPQSignature.selector);
        wallet.payService(R1, PROVIDER, COMPUTE, V1_3, man, 50e6, n, d, mpk, bad);
        assertEq(token.balanceOf(attacker), 0, "BRONT funds untouched");
        assertEq(wallet.balanceOf(R1), 200e6);
    }
}
