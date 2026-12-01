// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {BrontBase} from "./utils/BrontBase.sol";
import {ReleaseRegistry} from "../src/ReleaseRegistry.sol";
import {Attestation} from "../src/Attestation.sol";
import {MachineWallet} from "../src/MachineWallet.sol";
import {PQAuth} from "../src/PQAuth.sol";

/// The seven demo scenarios from the build prompt (§3), in order, as one test.
/// Robots are SIMULATED; ML-DSA is mocked here (vm.etch) — the testnet demo uses real ML-DSA-87.
contract EndToEndTest is BrontBase {
    bytes32 constant R1 = keccak256("robot-1");
    bytes32 constant R2 = keccak256("robot-2");
    bytes32 constant R3 = keccak256("robot-3");

    function test_demoScenarios() public {
        // setup: three robots registered by the maker credential
        _registerMachine(R1);
        _registerMachine(R2);
        _registerMachine(R3);

        // 1. maker, auditor and operator approve v1.3 (2-of-3 needed) -> approved; robots install it
        uint256 v13 = _propose(V1_3, _manifest(V1_3));
        _approve(v13, 0, makerPk);
        _approve(v13, 1, auditorPk);
        _approve(v13, 2, operatorPk);
        releases.activateRelease(v13);
        assertTrue(releases.isApproved(ROBOT, V1_3));
        _attest(R1, V1_3);
        _attest(R2, V1_3);
        _attest(R3, V1_3);
        _healthyProvider(); // a charging/compute provider machine on v1.3
        for (uint256 i = 0; i < 3; i++) {
            bytes32 r = [R1, R2, R3][i];
            _setPolicy(r, DAILY_CAP, _categories());
            _fund(r, 100e6);
        }

        // 2. attacker with only the maker's CLASSICAL EVM key pushes v1.4 -> reverts: no ML-DSA quorum
        address makerEvmKey = makeAddr("maker-classical-evm-key");
        vm.startPrank(makerEvmKey);
        uint256 v14 = _propose(V1_4, keccak256("malicious bundle v1.4"));
        vm.expectRevert(abi.encodeWithSelector(ReleaseRegistry.NoQuorum.selector, uint8(0)));
        releases.activateRelease(v14);
        // ...and cannot fake an ML-DSA approval either
        vm.expectRevert(PQAuth.InvalidPQSignature.selector);
        _approveAs(v14, 0, makerPk, attackerPk);
        vm.stopPrank();
        assertFalse(releases.isApproved(ROBOT, V1_4));

        // 3. push old v1.1 -> reverts: version rollback
        vm.expectRevert(abi.encodeWithSelector(ReleaseRegistry.VersionRollback.selector, V1_3, V1_1));
        releases.proposeRelease(ROBOT, V1_1, keccak256("old bundle v1.1"));

        // 4. robot replays an old attestation -> reverts: used challenge
        bytes32 ch = attestation.requestChallenge(R1);
        bytes memory pk1 = _machinePk(R1);
        bytes memory sig = _sig(pk1, _attestMsg(R1, V1_3, ch));
        attestation.submitAttestation(R1, V1_3, _manifest(V1_3), ch, pk1, sig);
        vm.expectRevert(Attestation.ChallengeUsed.selector);
        attestation.submitAttestation(R1, V1_3, _manifest(V1_3), ch, pk1, sig);

        // 5. revoked robot requests charging -> reverts: revoked
        _revokeMachine(R3);
        vm.expectRevert(MachineWallet.MachineRevoked.selector);
        _pay(R3, 5e6);

        // 6. healthy robot buys a service -> payment escrowed, provider's receipt releases it
        bytes32 pid = _pay(R1, 30e6);
        _confirm(pid, PROVIDER, keccak256("delivered"));
        assertEq(wallet.balanceOf(PROVIDER), 30e6);

        // 7. robot exceeds its daily cap -> reverts: over cap
        vm.expectRevert(abi.encodeWithSelector(MachineWallet.OverDailyCap.selector, 30e6, 25e6, DAILY_CAP));
        _pay(R1, 25e6);
        assertEq(wallet.balanceOf(PROVIDER), 30e6);
    }
}
