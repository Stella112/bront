// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {PQAuth} from "./PQAuth.sol";
import {FleetRegistry} from "./FleetRegistry.sol";

/// @title HardwareKeyRegistry — a machine's hardware-bound second key (change order 10.3)
/// @notice A machine binds a WebAuthn passkey (P-256 key held in the device's secure hardware) to its ML-DSA-87
///         identity. The binding — and any rebinding — needs the machine's own ML-DSA-87 signature, checked on-chain
///         with pqcVerify; a stolen classical key or a stolen passkey alone cannot change it. MachineWallet then
///         requires BOTH signatures (ML-DSA-87 + passkey) for every payment of such a machine.
contract HardwareKeyRegistry is PQAuth {
    bytes32 public constant BIND_HARDWARE_KEY_TYPEHASH =
        keccak256("BindHardwareKey(bytes32 machineId,bytes32 qx,bytes32 qy,uint256 nonce,uint256 deadline)");

    struct HardwareKey {
        bytes32 qx;
        bytes32 qy;
        uint64 boundAt;
    }

    FleetRegistry public immutable fleet;
    mapping(bytes32 => HardwareKey) internal _keys;

    error UnknownMachine();
    error MachineRevoked();
    error InvalidHardwareKey();

    event HardwareKeyBound(bytes32 indexed machineId, bytes32 qx, bytes32 qy);

    constructor(FleetRegistry fleet_) {
        fleet = fleet_;
    }

    function bindHardwareKey(
        bytes32 machineId,
        bytes32 qx,
        bytes32 qy,
        bytes calldata machinePubkey,
        uint256 nonce,
        uint256 deadline,
        bytes calldata sig
    ) external {
        FleetRegistry.Machine memory m = fleet.getMachine(machineId);
        if (!m.registered) revert UnknownMachine();
        if (m.revoked) revert MachineRevoked();
        if (qx == bytes32(0) && qy == bytes32(0)) revert InvalidHardwareKey();
        _checkDeadline(deadline);
        _useNonce(m.machineKeyHash, nonce);
        _verifyPQ(
            machinePubkey,
            m.machineKeyHash,
            abi.encode(DOMAIN, block.chainid, address(this), BIND_HARDWARE_KEY_TYPEHASH, machineId, qx, qy, nonce, deadline),
            sig
        );
        _keys[machineId] = HardwareKey(qx, qy, uint64(block.timestamp));
        emit HardwareKeyBound(machineId, qx, qy);
    }

    function hardwareKey(bytes32 machineId) external view returns (bool bound, bytes32 qx, bytes32 qy) {
        HardwareKey memory k = _keys[machineId];
        return (k.boundAt != 0, k.qx, k.qy);
    }
}
