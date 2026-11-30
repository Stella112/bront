// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {BrontBase} from "./utils/BrontBase.sol";
import {Attestation} from "../src/Attestation.sol";
import {PQAuth} from "../src/PQAuth.sol";

contract AttestationTest is BrontBase {
    bytes32 constant R1 = keccak256("robot-1");

    function setUp() public override {
        super.setUp();
        _approvedRelease(V1_3);
        _registerMachine(R1);
    }

    function test_freshAttestationRecorded() public {
        _attest(R1, V1_3);
        assertEq(attestation.lastFreshAt(R1), block.timestamp);
        assertEq(attestation.firmwareVersion(R1), V1_3);
    }

    function test_replayedChallengeFails() public {
        bytes32 ch = attestation.requestChallenge(R1);
        bytes memory mpk = _machinePk(R1);
        bytes memory sig = _sig(mpk, _attestMsg(R1, V1_3, ch));
        attestation.submitAttestation(R1, V1_3, _manifest(V1_3), ch, mpk, sig);
        vm.expectRevert(Attestation.ChallengeUsed.selector);
        attestation.submitAttestation(R1, V1_3, _manifest(V1_3), ch, mpk, sig);
    }

    function test_expiredChallengeFails() public {
        bytes32 ch = attestation.requestChallenge(R1);
        (, uint64 exp,) = attestation.challenges(ch);
        bytes memory mpk = _machinePk(R1);
        vm.roll(exp + 1);
        vm.expectRevert(abi.encodeWithSelector(Attestation.ChallengeExpired.selector, exp));
        attestation.submitAttestation(R1, V1_3, _manifest(V1_3), ch, mpk, _sig(mpk, _attestMsg(R1, V1_3, ch)));
    }

    function test_unapprovedFirmwareFails() public {
        bytes32 ch = attestation.requestChallenge(R1);
        bytes memory mpk = _machinePk(R1);
        vm.expectRevert(abi.encodeWithSelector(Attestation.FirmwareNotApproved.selector, V1_4));
        attestation.submitAttestation(R1, V1_4, _manifest(V1_4), ch, mpk, _sig(mpk, _attestMsg(R1, V1_4, ch)));
    }

    /// v2: approved version, but the machine runs a different build (manifest hash) → refused
    function test_wrongManifestForApprovedVersionFails() public {
        bytes32 ch = attestation.requestChallenge(R1);
        bytes memory mpk = _machinePk(R1);
        bytes32 evil = keccak256("unapproved build claiming v1.3");
        vm.expectRevert(abi.encodeWithSelector(Attestation.FirmwareNotApproved.selector, V1_3));
        attestation.submitAttestation(R1, V1_3, evil, ch, mpk, _sig(mpk, _attestMsgM(R1, V1_3, evil, ch)));
    }

    function test_attestationRecordsManifest() public {
        _attest(R1, V1_3);
        assertEq(attestation.firmwareManifest(R1), _manifest(V1_3));
    }

    function test_challengeBoundToMachine() public {
        bytes32 R2 = keccak256("robot-2");
        _registerMachine(R2);
        bytes32 ch = attestation.requestChallenge(R1);
        bytes memory mpk = _machinePk(R2);
        vm.expectRevert(Attestation.UnknownChallenge.selector);
        attestation.submitAttestation(R2, V1_3, _manifest(V1_3), ch, mpk, _sig(mpk, _attestMsg(R2, V1_3, ch)));
    }

    function test_wrongMachineKeyFails() public {
        bytes32 ch = attestation.requestChallenge(R1);
        vm.expectRevert(PQAuth.WrongKeyHash.selector);
        attestation.submitAttestation(R1, V1_3, _manifest(V1_3), ch, attackerPk, _sig(attackerPk, _attestMsg(R1, V1_3, ch)));
    }

    function test_revokedMachineCannotAttest() public {
        _revokeMachine(R1);
        vm.expectRevert(Attestation.MachineRevoked.selector);
        attestation.requestChallenge(R1);
    }
}
