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
            abi.encode(DOMAIN, block.chainid, address(fleet), T_REGISTER_MACHINE, R1, ROBOT, mh, uint8(0), bytes32(0), uint256(1), d);
        bytes memory popMsg = abi.encode(DOMAIN, block.chainid, address(fleet), T_MACHINE_POP, R1, mh);
        // attacker signs instead of the maker, presenting the maker's public key
        vm.expectRevert(PQAuth.InvalidPQSignature.selector);
        fleet.registerMachine(R1, ROBOT, 0, bytes32(0), mpk, makerPk, _sig(attackerPk, makerMsg), _sig(mpk, popMsg), 1, d);
        // attacker presents its own key as maker
        vm.expectRevert(PQAuth.WrongKeyHash.selector);
        fleet.registerMachine(R1, ROBOT, 0, bytes32(0), mpk, attackerPk, _sig(attackerPk, makerMsg), _sig(mpk, popMsg), 2, d);
    }

    function test_machineWithoutProofOfPossessionFails() public {
        bytes memory mpk = _machinePk(R1);
        bytes32 mh = keccak256(mpk);
        uint256 d = _deadline();
        bytes memory makerMsg =
            abi.encode(DOMAIN, block.chainid, address(fleet), T_REGISTER_MACHINE, R1, ROBOT, mh, uint8(0), bytes32(0), uint256(1), d);
        vm.expectRevert(PQAuth.InvalidPQSignature.selector);
        fleet.registerMachine(R1, ROBOT, 0, bytes32(0), mpk, makerPk, _sig(makerPk, makerMsg), _sig(attackerPk, bytes("x")), 1, d);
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
        bytes memory m = abi.encode(DOMAIN, block.chainid, address(fleet), T_REVOKE_MACHINE, R1, 1, d);
        vm.expectRevert(PQAuth.WrongKeyHash.selector);
        fleet.revokeMachine(R1, makerPk, 1, d, _sig(makerPk, m));
    }

    // ----- v3: consumer / provider kinds, KEM key binding -----

    function test_providerRegistersWithCategory() public {
        _registerProvider(PROVIDER, COMPUTE);
        FleetRegistry.Machine memory m = fleet.getMachine(PROVIDER);
        assertEq(m.kind, 1);
        assertEq(m.serviceCategory, COMPUTE);
    }

    function test_providerWithoutCategoryFails() public {
        vm.expectRevert(FleetRegistry.InvalidKind.selector);
        _register(PROVIDER, 1, bytes32(0));
        vm.expectRevert(FleetRegistry.InvalidKind.selector);
        _register(PROVIDER, 2, COMPUTE);
    }

    /// the maker signs kind + category: a consumer credential cannot be replayed as a provider
    function test_kindIsInsideMakerCredential() public {
        bytes memory mpk = _machinePk(R1);
        bytes32 mh = keccak256(mpk);
        uint256 d = _deadline();
        bytes memory consumerMsg =
            abi.encode(DOMAIN, block.chainid, address(fleet), T_REGISTER_MACHINE, R1, ROBOT, mh, uint8(0), bytes32(0), uint256(7), d);
        bytes memory popMsg = abi.encode(DOMAIN, block.chainid, address(fleet), T_MACHINE_POP, R1, mh);
        vm.expectRevert(PQAuth.InvalidPQSignature.selector);
        fleet.registerMachine(R1, ROBOT, 1, COMPUTE, mpk, makerPk, _sig(makerPk, consumerMsg), _sig(mpk, popMsg), 7, d);
    }

    function test_bindKemKey() public {
        _registerMachine(R1);
        _bindKem(R1);
        assertEq(fleet.getMachine(R1).kemKeyHash, keccak256(_kemPk(R1)));
    }

    function test_bindKemKeyNeedsMachineSignature() public {
        _registerMachine(R1);
        bytes memory kem = _kemPk(R1);
        uint256 d = _deadline();
        bytes memory m = abi.encode(DOMAIN, block.chainid, address(fleet), T_BIND_KEM_KEY, R1, keccak256(kem), uint256(1), d);
        bytes memory mpk = _machinePk(R1);
        vm.expectRevert(PQAuth.InvalidPQSignature.selector);
        fleet.bindKemKey(R1, kem, mpk, 1, d, _sig(operatorPk, m));
    }

    function test_bindKemKeyWrongLengthFails() public {
        _registerMachine(R1);
        bytes memory mpk = _machinePk(R1);
        uint256 d = _deadline();
        vm.expectRevert(FleetRegistry.InvalidKemKey.selector);
        fleet.bindKemKey(R1, new bytes(1184), mpk, 1, d, hex"00");
    }

    function test_revokedMachineCannotBindKem() public {
        _registerMachine(R1);
        _revokeMachine(R1);
        vm.expectRevert(FleetRegistry.MachineRevoked.selector);
        _bindKem(R1);
    }
}
