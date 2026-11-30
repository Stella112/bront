// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {PQAuth} from "./PQAuth.sol";
import {ReleaseRegistry} from "./ReleaseRegistry.sol";

/// @title FleetRegistry — machines registered by a maker ML-DSA-87 credential, revocable by the operator
/// @dev Change from build prompt §4: registerMachine takes the full machine public key (not only its hash)
///      because the machine's proof of possession cannot be verified without it. Only the hash is stored.
contract FleetRegistry is PQAuth {
    bytes32 public constant REGISTER_MACHINE_TYPEHASH = keccak256(
        "RegisterMachine(bytes32 machineId,bytes32 deviceClass,bytes32 machineKeyHash,uint256 nonce,uint256 deadline)"
    );
    bytes32 public constant MACHINE_POP_TYPEHASH = keccak256("MachinePoP(bytes32 machineId,bytes32 machineKeyHash)");
    bytes32 public constant REVOKE_MACHINE_TYPEHASH =
        keccak256("RevokeMachine(bytes32 machineId,uint256 nonce,uint256 deadline)");

    struct Machine {
        bytes32 deviceClass;
        bytes32 machineKeyHash;
        bytes32 makerKeyHash; // maker credential the machine was registered under
        bool registered;
        bool revoked;
    }

    ReleaseRegistry public immutable releases;
    mapping(bytes32 => Machine) internal _machines;
    uint256 public machineCount;

    error InvalidMachineId();
    error AlreadyRegistered();
    error UnknownMachine();
    error MachineRevoked();
    error RolesNotLocked();

    event MachineRegistered(bytes32 indexed machineId, bytes32 indexed deviceClass, bytes32 machineKeyHash);
    event MachineRevokedEvent(bytes32 indexed machineId);

    constructor(ReleaseRegistry releases_) {
        releases = releases_;
    }

    function registerMachine(
        bytes32 machineId,
        bytes32 deviceClass,
        bytes calldata machinePubkey,
        bytes calldata makerPubkey,
        bytes calldata makerSig,
        bytes calldata popSig,
        uint256 nonce,
        uint256 deadline
    ) external {
        if (!releases.rolesLocked()) revert RolesNotLocked();
        if (machineId == bytes32(0)) revert InvalidMachineId();
        if (_machines[machineId].registered) revert AlreadyRegistered();
        _checkDeadline(deadline);
        bytes32 makerHash = releases.roleKeyHash(releases.MAKER());
        _useNonce(makerHash, nonce);
        bytes32 machineKeyHash = keccak256(machinePubkey);
        // 1) maker credential over (machineId, deviceClass, machine key)
        _verifyPQ(
            makerPubkey,
            makerHash,
            abi.encode(
                DOMAIN, block.chainid, address(this), REGISTER_MACHINE_TYPEHASH,
                machineId, deviceClass, machineKeyHash, nonce, deadline
            ),
            makerSig
        );
        // 2) machine proof of possession
        _verifyPQ(
            machinePubkey,
            machineKeyHash,
            abi.encode(DOMAIN, block.chainid, address(this), MACHINE_POP_TYPEHASH, machineId, machineKeyHash),
            popSig
        );
        _machines[machineId] = Machine(deviceClass, machineKeyHash, makerHash, true, false);
        machineCount++;
        emit MachineRegistered(machineId, deviceClass, machineKeyHash);
    }

    function revokeMachine(
        bytes32 machineId,
        bytes calldata operatorPubkey,
        uint256 nonce,
        uint256 deadline,
        bytes calldata sig
    ) external {
        Machine storage m = _machines[machineId];
        if (!m.registered) revert UnknownMachine();
        if (m.revoked) revert MachineRevoked();
        _checkDeadline(deadline);
        bytes32 opHash = releases.roleKeyHash(releases.OPERATOR());
        _useNonce(opHash, nonce);
        _verifyPQ(
            operatorPubkey,
            opHash,
            abi.encode(DOMAIN, block.chainid, address(this), REVOKE_MACHINE_TYPEHASH, machineId, nonce, deadline),
            sig
        );
        m.revoked = true;
        emit MachineRevokedEvent(machineId);
    }

    function getMachine(bytes32 machineId) external view returns (Machine memory) {
        return _machines[machineId];
    }

    function isRevoked(bytes32 machineId) external view returns (bool) {
        return _machines[machineId].revoked;
    }

    /// @notice Registered under the CURRENT maker key. (Maker key rotation is a stretch item; today the
    ///         maker key is fixed once roles are locked, so this equals "registered".)
    function hasActiveCredential(bytes32 machineId) public view returns (bool) {
        Machine storage m = _machines[machineId];
        return m.registered && m.makerKeyHash == releases.roleKeyHash(releases.MAKER());
    }
}
