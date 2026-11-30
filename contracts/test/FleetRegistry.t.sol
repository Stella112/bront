// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {BrontBase} from "./utils/BrontBase.sol";
import {FleetRegistry} from "../src/FleetRegistry.sol";
import {PQAuth} from "../src/PQAuth.sol";

contract FleetRegistryTest is BrontBase {
    bytes32 constant R1 = keccak256("robot-1");

    function test_makerSignedMachineRegisters() public {
        _registerMachine(R1);
        FleetRegistry.Machine memory m = fleet.getMachine(R1);
        assertTrue(m.registered);
        assertEq(m.machineKeyHash, keccak256(_machinePk(R1)));
        assertTrue(fleet.hasActiveCredential(R1));
    }

    function test_machineWithoutMakerSignatureFails() public {
        bytes memory mpk = _machinePk(R1);
        bytes32 mh = keccak256(mpk);
        uint256 d = _deadline();
        bytes memory makerMsg =
            abi.encode(DOMAIN, block.chainid, address(fleet), fleet.REGISTER_MACHINE_TYPEHASH(), R1, ROBOT, mh, 1, d);
        bytes memory popMsg = abi.encode(DOMAIN, block.chainid, address(fleet), fleet.MACHINE_POP_TYPEHASH(), R1, mh);
        // attacker signs instead of the maker, presenting the maker's public key
        vm.expectRevert(PQAuth.InvalidPQSignature.selector);
        fleet.registerMachine(R1, ROBOT, mpk, makerPk, _sig(attackerPk, makerMsg), _sig(mpk, popMsg), 1, d);
        // attacker presents its own key as maker
        vm.expectRevert(PQAuth.WrongKeyHash.selector);
        fleet.registerMachine(R1, ROBOT, mpk, attackerPk, _sig(attackerPk, makerMsg), _sig(mpk, popMsg), 2, d);
    }

    function test_machineWithoutProofOfPossessionFails() public {
        bytes memory mpk = _machinePk(R1);
        bytes32 mh = keccak256(mpk);
        uint256 d = _deadline();
        bytes memory makerMsg =
            abi.encode(DOMAIN, block.chainid, address(fleet), fleet.REGISTER_MACHINE_TYPEHASH(), R1, ROBOT, mh, 1, d);
        vm.expectRevert(PQAuth.InvalidPQSignature.selector);
        fleet.registerMachine(R1, ROBOT, mpk, makerPk, _sig(makerPk, makerMsg), _sig(attackerPk, bytes("x")), 1, d);
    }

    function test_cannotRegisterTwice() public {
        _registerMachine(R1);
        vm.expectRevert(FleetRegistry.AlreadyRegistered.selector);
        _registerMachine(R1);
    }

    function test_revokedMachineStaysRevoked() public {
        _registerMachine(R1);
        _revokeMachine(R1);
        assertTrue(fleet.isRevoked(R1));
        vm.expectRevert(FleetRegistry.MachineRevoked.selector);
        _revokeMachine(R1);
        // cannot be re-registered to clear the flag
        vm.expectRevert(FleetRegistry.AlreadyRegistered.selector);
        _registerMachine(R1);
        assertTrue(fleet.isRevoked(R1));
    }

    function test_onlyOperatorRevokes() public {
        _registerMachine(R1);
        uint256 d = _deadline();
        bytes memory m = abi.encode(DOMAIN, block.chainid, address(fleet), fleet.REVOKE_MACHINE_TYPEHASH(), R1, 1, d);
        vm.expectRevert(PQAuth.WrongKeyHash.selector);
        fleet.revokeMachine(R1, makerPk, 1, d, _sig(makerPk, m));
    }
}
