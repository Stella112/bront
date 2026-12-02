// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {BrontBase} from "./utils/BrontBase.sol";
import {MachineWallet} from "../src/MachineWallet.sol";
import {PQAuth} from "../src/PQAuth.sol";

/// v6: a withdrawal needs the machine's AND the operator's ML-DSA-87 signatures over the same Withdraw message.
/// Threat: a thief who stole a machine's ML-DSA-87 key tries to move the machine's balance to an address it controls.
contract WalletV6Test is BrontBase {
    bytes32 constant R1 = keccak256("robot-1");
    address thief = address(0x7E1F);

    function setUp() public override {
        super.setUp();
        _approvedRelease(V1_3);
        _healthyMachine(R1);
    }

    function _withdrawMsg(bytes32 id, address to, uint256 amount, uint256 n, uint256 d) internal view returns (bytes memory) {
        return abi.encode(DOMAIN, block.chainid, address(wallet), T_WITHDRAW, id, to, amount, n, d);
    }

    function test_stolenMachineKeyAloneCannotWithdraw() public {
        uint256 before = wallet.balanceOf(R1);
        uint256 n = _nonce();
        uint256 d = _deadline();
        bytes memory mpk = _machinePk(R1);
        bytes memory m = _withdrawMsg(R1, thief, 1e6, n, d);
        // the thief has the machine key, so it can produce a valid machine signature, but not the operator's
        vm.expectRevert(PQAuth.InvalidPQSignature.selector);
        wallet.withdraw(R1, thief, 1e6, n, d, mpk, _sig(mpk, m), operatorPk, _sig(attackerPk, m));
        assertEq(wallet.balanceOf(R1), before);
        assertEq(token.balanceOf(thief), 0);
    }

    function test_thiefCannotPassItsOwnKeyAsOperator() public {
        uint256 n = _nonce();
        uint256 d = _deadline();
        bytes memory mpk = _machinePk(R1);
        bytes memory m = _withdrawMsg(R1, thief, 1e6, n, d);
        vm.expectRevert(abi.encodeWithSelector(PQAuth.WrongKeyHash.selector));
        wallet.withdraw(R1, thief, 1e6, n, d, mpk, _sig(mpk, m), attackerPk, _sig(attackerPk, m));
    }

    function test_machineKeyCannotStandInForOperator() public {
        uint256 n = _nonce();
        uint256 d = _deadline();
        bytes memory mpk = _machinePk(R1);
        bytes memory m = _withdrawMsg(R1, thief, 1e6, n, d);
        vm.expectRevert(abi.encodeWithSelector(PQAuth.WrongKeyHash.selector));
        wallet.withdraw(R1, thief, 1e6, n, d, mpk, _sig(mpk, m), mpk, _sig(mpk, m));
    }

    function test_operatorAloneCannotWithdraw() public {
        uint256 n = _nonce();
        uint256 d = _deadline();
        bytes memory mpk = _machinePk(R1);
        bytes memory m = _withdrawMsg(R1, thief, 1e6, n, d);
        vm.expectRevert(PQAuth.InvalidPQSignature.selector);
        wallet.withdraw(R1, thief, 1e6, n, d, mpk, _sig(attackerPk, m), operatorPk, _sig(operatorPk, m));
    }

    function test_operatorSignatureIsBoundToTheMessage() public {
        // the operator approved 1 fUSD to address(0xBEEF); the thief reuses that signature for itself
        uint256 n = _nonce();
        uint256 d = _deadline();
        bytes memory mpk = _machinePk(R1);
        bytes memory approved = _withdrawMsg(R1, address(0xBEEF), 1e6, n, d);
        bytes memory stolen = _withdrawMsg(R1, thief, 1e6, n, d);
        vm.expectRevert(PQAuth.InvalidPQSignature.selector);
        wallet.withdraw(R1, thief, 1e6, n, d, mpk, _sig(mpk, stolen), operatorPk, _sig(operatorPk, approved));
    }

    function test_bothSignaturesWithdraw() public {
        uint256 before = wallet.balanceOf(R1);
        _withdraw(R1, address(0xBEEF), 1e6);
        assertEq(token.balanceOf(address(0xBEEF)), 1e6);
        assertEq(wallet.balanceOf(R1), before - 1e6);
    }

    function test_withdrawCannotBeReplayed() public {
        uint256 n = _nonce();
        uint256 d = _deadline();
        bytes memory mpk = _machinePk(R1);
        bytes memory m = _withdrawMsg(R1, address(0xBEEF), 1e6, n, d);
        wallet.withdraw(R1, address(0xBEEF), 1e6, n, d, mpk, _sig(mpk, m), operatorPk, _sig(operatorPk, m));
        vm.expectRevert();
        wallet.withdraw(R1, address(0xBEEF), 1e6, n, d, mpk, _sig(mpk, m), operatorPk, _sig(operatorPk, m));
        assertEq(token.balanceOf(address(0xBEEF)), 1e6);
    }
}
