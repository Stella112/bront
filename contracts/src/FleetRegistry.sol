// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {PQAuth} from "./PQAuth.sol";
import {ReleaseRegistry} from "./ReleaseRegistry.sol";

/// @title FleetRegistry — machines registered by a maker ML-DSA-87 credential, revocable by the operator
/// @notice v3 (change orders 9.2 / 9.3): each machine is a Consumer or a Provider (with a service category,
///         e.g. COMPUTE); the maker signs kind + category into the credential. A machine can bind an
///         ML-KEM-1024 public key (for sealed fixes) with its own ML-DSA-87 signature.
/// @dev registerMachine takes the full machine public key (not only its hash) because the machine's proof of
///      possession cannot be verified without it. Only the hash is stored.
contract FleetRegistry is PQAuth {
    uint8 public constant KIND_CONSUMER = 0;
    uint8 public constant KIND_PROVIDER = 1;
    uint256 public constant KEM_PUBKEY_LENGTH = 1568; // ML-KEM-1024 encapsulation key (FIPS 203)

    bytes32 public constant REGISTER_MACHINE_TYPEHASH = keccak256(
        "RegisterMachine(bytes32 machineId,bytes32 deviceClass,bytes32 machineKeyHash,uint8 kind,bytes32 serviceCategory,uint256 nonce,uint256 deadline)"
    );
    bytes32 public constant MACHINE_POP_TYPEHASH = keccak256("MachinePoP(bytes32 machineId,bytes32 machineKeyHash)");
    bytes32 public constant REVOKE_MACHINE_TYPEHASH =
        keccak256("RevokeMachine(bytes32 machineId,uint256 nonce,uint256 deadline)");
    bytes32 public constant BIND_KEM_KEY_TYPEHASH =
        keccak256("BindKemKey(bytes32 machineId,bytes32 kemKeyHash,uint256 nonce,uint256 deadline)");

    struct Machine {
        bytes32 deviceClass;
        bytes32 machineKeyHash;
        bytes32 makerKeyHash; // maker credential the machine was registered under
        bool registered;
        bool revoked;
        uint8 kind; // KIND_CONSUMER | KIND_PROVIDER
        bytes32 serviceCategory; // providers only, e.g. keccak256("COMPUTE")
        bytes32 kemKeyHash; // keccak256 of the bound ML-KEM-1024 public key (0 = none)
    }

    ReleaseRegistry public immutable releases;
    mapping(bytes32 => Machine) internal _machines;
    uint256 public machineCount;

    error InvalidMachineId();
    error AlreadyRegistered();
    error UnknownMachine();
    error MachineRevoked();
    error RolesNotLocked();
    error InvalidKind();
    error InvalidKemKey();

    event MachineRegistered(bytes32 indexed machineId, bytes32 indexed deviceClass, bytes32 machineKeyHash, uint8 kind, bytes32 serviceCategory);
    event MachineRevokedEvent(bytes32 indexed machineId);
    /// full key emitted so fix publishers can read the recipient list from chain
    event KemKeyBound(bytes32 indexed machineId, bytes32 kemKeyHash, bytes kemPubkey);

    constructor(ReleaseRegistry releases_) {
        releases = releases_;
    }

    function registerMachine(
        bytes32 machineId,
        bytes32 deviceClass,
        uint8 kind,
        bytes32 serviceCategory,
        bytes calldata machinePubkey,
        bytes calldata makerPubkey,
        bytes calldata makerSig,
        bytes calldata popSig,
        uint256 nonce,
        uint256 deadline
    ) external {
        if (!releases.rolesLocked()) revert RolesNotLocked();
        if (machineId == bytes32(0)) revert InvalidMachineId();
        if (kind > KIND_PROVIDER || (kind == KIND_PROVIDER && serviceCategory == bytes32(0))) revert InvalidKind();
        if (_machines[machineId].registered) revert AlreadyRegistered();
        _checkDeadline(deadline);
        bytes32 makerHash = releases.roleKeyHash(releases.MAKER());
        _useNonce(makerHash, nonce);
        bytes32 machineKeyHash = keccak256(machinePubkey);
        // 1) maker credential over (machineId, deviceClass, machine key, kind, category)
        _verifyPQ(
            makerPubkey,
            makerHash,
            abi.encode(
                DOMAIN, block.chainid, address(this), REGISTER_MACHINE_TYPEHASH,
                machineId, deviceClass, machineKeyHash, kind, serviceCategory, nonce, deadline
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
        _machines[machineId] = Machine(deviceClass, machineKeyHash, makerHash, true, false, kind, serviceCategory, bytes32(0));
        machineCount++;
        emit MachineRegistered(machineId, deviceClass, machineKeyHash, kind, serviceCategory);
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

    /// @notice Bind the machine's ML-KEM-1024 public key to its ML-DSA-87 identity (signed by the machine).
    function bindKemKey(
        bytes32 machineId,
        bytes calldata kemPubkey,
        bytes calldata machinePubkey,
        uint256 nonce,
        uint256 deadline,
        bytes calldata sig
    ) external {
        Machine storage m = _machines[machineId];
        if (!m.registered) revert UnknownMachine();
        if (m.revoked) revert MachineRevoked();
        if (kemPubkey.length != KEM_PUBKEY_LENGTH) revert InvalidKemKey();
        _checkDeadline(deadline);
        _useNonce(m.machineKeyHash, nonce);
        bytes32 kemHash = keccak256(kemPubkey);
        _verifyPQ(
            machinePubkey,
            m.machineKeyHash,
            abi.encode(DOMAIN, block.chainid, address(this), BIND_KEM_KEY_TYPEHASH, machineId, kemHash, nonce, deadline),
            sig
        );
        m.kemKeyHash = kemHash;
        emit KemKeyBound(machineId, kemHash, kemPubkey);
    }

    function getMachine(bytes32 machineId) external view returns (Machine memory) {
        return _machines[machineId];
    }

    function isRevoked(bytes32 machineId) external view returns (bool) {
        return _machines[machineId].revoked;
    }

    /// @notice Registered under the CURRENT maker key. (Maker key rotation is out of scope; today the maker key is
    ///         fixed once roles are locked, so this equals "registered".)
    function hasActiveCredential(bytes32 machineId) public view returns (bool) {
        Machine storage m = _machines[machineId];
        return m.registered && m.makerKeyHash == releases.roleKeyHash(releases.MAKER());
    }
}
