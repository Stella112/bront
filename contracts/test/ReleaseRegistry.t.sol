// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {BrontBase} from "./utils/BrontBase.sol";
import {ReleaseRegistry} from "../src/ReleaseRegistry.sol";
import {PQAuth} from "../src/PQAuth.sol";

contract ReleaseRegistryTest is BrontBase {
    function test_twoDistinctRolesApprove() public {
        uint256 id = _propose(V1_3, keccak256("m"));
        _approve(id, 0, makerPk);
        _approve(id, 2, operatorPk);
        releases.activateRelease(id);
        assertTrue(releases.isApproved(ROBOT, V1_3));
        assertEq(releases.lastApprovedVersion(ROBOT), V1_3);
    }

    function test_sameRoleTwiceFails() public {
        uint256 id = _propose(V1_3, keccak256("m"));
        _approve(id, 0, makerPk);
        vm.expectRevert(abi.encodeWithSelector(ReleaseRegistry.RoleAlreadySigned.selector, uint8(0)));
        _approve(id, 0, makerPk);
    }

    function test_oneApprovalIsNotEnough() public {
        uint256 id = _propose(V1_3, keccak256("m"));
        _approve(id, 0, makerPk);
        vm.expectRevert(abi.encodeWithSelector(ReleaseRegistry.NoQuorum.selector, uint8(1)));
        releases.activateRelease(id);
        assertFalse(releases.isApproved(ROBOT, V1_3));
    }

    function test_zeroApprovalsNoQuorum() public {
        uint256 id = _propose(V1_4, keccak256("m"));
        vm.expectRevert(abi.encodeWithSelector(ReleaseRegistry.NoQuorum.selector, uint8(0)));
        releases.activateRelease(id);
    }

    function test_roleKeyCannotSignForAnotherRole() public {
        uint256 id = _propose(V1_3, keccak256("m"));
        // maker key presented as auditor
        vm.expectRevert(PQAuth.WrongKeyHash.selector);
        _approveAs(id, 1, makerPk, makerPk);
    }

    function test_forgedSignatureFails() public {
        uint256 id = _propose(V1_3, keccak256("m"));
        // right public key, signature from a different (attacker) key
        vm.expectRevert(PQAuth.InvalidPQSignature.selector);
        _approveAs(id, 0, makerPk, attackerPk);
    }

    function test_versionRollbackFailsAtPropose() public {
        _approvedRelease(V1_3);
        vm.expectRevert(abi.encodeWithSelector(ReleaseRegistry.VersionRollback.selector, V1_3, V1_1));
        _propose(V1_1, keccak256("old"));
    }

    function test_versionRollbackFailsAtActivate() public {
        // v1.1 proposed early, then v1.3 approved, then v1.1 reaches quorum: must not activate
        uint256 old = _propose(V1_1, keccak256("old"));
        _approvedRelease(V1_3);
        _approve(old, 0, makerPk);
        _approve(old, 1, auditorPk);
        vm.expectRevert(abi.encodeWithSelector(ReleaseRegistry.VersionRollback.selector, V1_3, V1_1));
        releases.activateRelease(old);
    }

    function test_revokedReleaseCannotBeReapproved() public {
        uint256 id = _approvedRelease(V1_3);
        _revoke(id, 0, makerPk);
        assertTrue(releases.isApproved(ROBOT, V1_3), "one revocation vote is not enough");
        _revoke(id, 2, operatorPk);
        assertFalse(releases.isApproved(ROBOT, V1_3));
        vm.expectRevert(ReleaseRegistry.ReleaseIsRevoked.selector);
        _approve(id, 2, operatorPk);
        vm.expectRevert(ReleaseRegistry.ReleaseIsRevoked.selector);
        releases.activateRelease(id);
    }

    function test_rolesLockedAfterSetup() public {
        vm.expectRevert(ReleaseRegistry.RolesLocked.selector);
        releases.registerRoleKey(0, attackerPk, hex"00");
    }

    function test_onlyAdminRegistersRoles() public {
        ReleaseRegistry fresh = new ReleaseRegistry();
        vm.prank(makeAddr("attacker"));
        vm.expectRevert(ReleaseRegistry.NotAdmin.selector);
        fresh.registerRoleKey(0, makerPk, hex"00");
    }

    function test_roleKeyNeedsProofOfPossession() public {
        ReleaseRegistry fresh = new ReleaseRegistry();
        vm.expectRevert(PQAuth.InvalidPQSignature.selector);
        fresh.registerRoleKey(0, makerPk, _sig(attackerPk, bytes("not a pop")));
    }
}
