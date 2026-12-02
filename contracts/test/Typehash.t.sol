// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {BrontBase} from "./utils/BrontBase.sol";

/// The test base duplicates every typehash string; these must equal the contracts' constants.
contract TypehashTest is BrontBase {
    function test_typehashesMatchContracts() public view {
        assertEq(releases.REGISTER_ROLE_KEY_TYPEHASH(), T_REGISTER_ROLE_KEY);
        assertEq(releases.APPROVE_RELEASE_TYPEHASH(), T_APPROVE_RELEASE);
        assertEq(releases.REVOKE_RELEASE_TYPEHASH(), T_REVOKE_RELEASE);
        assertEq(fleet.REGISTER_MACHINE_TYPEHASH(), T_REGISTER_MACHINE);
        assertEq(fleet.MACHINE_POP_TYPEHASH(), T_MACHINE_POP);
        assertEq(fleet.REVOKE_MACHINE_TYPEHASH(), T_REVOKE_MACHINE);
        assertEq(attestation.ATTEST_TYPEHASH(), T_ATTEST);
        assertEq(wallet.SET_POLICY_TYPEHASH(), T_SET_POLICY);
        assertEq(wallet.PAY_SERVICE_TYPEHASH(), T_PAY_SERVICE);
        assertEq(releases.RECALL_RELEASE_TYPEHASH(), T_RECALL_RELEASE);
        assertEq(fleet.BIND_KEM_KEY_TYPEHASH(), T_BIND_KEM_KEY);
        assertEq(wallet.CONFIRM_DELIVERY_TYPEHASH(), T_CONFIRM_DELIVERY);
        assertEq(wallet.RECLAIM_TYPEHASH(), T_RECLAIM);
        assertEq(wallet.WITHDRAW_TYPEHASH(), T_WITHDRAW);
        assertEq(wallet.OVERRIDE_TYPEHASH(), T_OVERRIDE);
        assertEq(hwKeys.BIND_HARDWARE_KEY_TYPEHASH(), T_BIND_HARDWARE_KEY);
        assertEq(incidents.REGISTER_INSURER_TYPEHASH(), T_REGISTER_INSURER);
        assertEq(incidents.POST_INCIDENT_TYPEHASH(), T_POST_INCIDENT);
        assertEq(fixes.PUBLISH_FIX_TYPEHASH(), T_PUBLISH_FIX);
        assertEq(fixes.ACK_FIX_TYPEHASH(), T_ACK_FIX);
        // v5
        assertEq(wallet.DISPUTE_TYPEHASH(), keccak256("Dispute(bytes32 paymentId,bytes32 reasonHash,uint256 nonce,uint256 deadline)"));
        assertEq(wallet.RESOLVE_DISPUTE_TYPEHASH(), keccak256("ResolveDispute(bytes32 paymentId,bool payProvider,uint256 nonce,uint256 deadline)"));
        assertEq(wallet.SET_VELOCITY_TYPEHASH(), keccak256("SetVelocity(bytes32 machineId,uint32 maxPaymentsPerHour,uint256 nonce,uint256 deadline)"));
        assertEq(wallet.UNFREEZE_TYPEHASH(), keccak256("Unfreeze(bytes32 machineId,uint256 nonce,uint256 deadline)"));
    }
}
