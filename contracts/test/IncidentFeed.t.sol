// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {BrontBase} from "./utils/BrontBase.sol";
import {IncidentFeed} from "../src/IncidentFeed.sol";
import {PQAuth} from "../src/PQAuth.sol";

/// Change order 10.4 — insurer feed: operator-signed (ML-DSA-87) hashes of sealed incident reports.
contract IncidentFeedTest is BrontBase {
    bytes internal insurerPk = bytes("TEST insurer ML-DSA public key");
    bytes32 constant KEM = keccak256("insurer ml-kem-1024 key");
    bytes32 constant MACHINE = keccak256("robot-1");
    bytes32 constant REF = keccak256("0xrefused-payment-tx");
    string constant URI = "https://bront.example/vault/incident-1.qseal";

    function _registerInsurer(bytes memory pk, bytes memory signer) internal {
        bytes32 kh = keccak256(pk);
        bytes memory m = abi.encode(DOMAIN, block.chainid, address(incidents), T_REGISTER_INSURER, kh, KEM);
        incidents.registerInsurer(pk, KEM, _sig(signer, m));
    }

    function _post(bytes32 ref, bytes32 envHash, bytes memory pk, bytes memory signer) internal {
        uint256 n = _nonce();
        uint256 d = _deadline();
        bytes memory m = abi.encode(DOMAIN, block.chainid, address(incidents), T_POST_INCIDENT, MACHINE, uint8(3), envHash, ref, URI, n, d);
        incidents.postIncident(MACHINE, 3, envHash, ref, URI, pk, n, d, _sig(signer, m));
    }

    function test_insurerRegisteredWithProofOfPossession() public {
        vm.expectRevert(PQAuth.InvalidPQSignature.selector);
        _registerInsurer(insurerPk, attackerPk);
        _registerInsurer(insurerPk, insurerPk);
        assertEq(incidents.insurerKeyHash(), keccak256(insurerPk));
        assertEq(incidents.insurerKemKeyHash(), KEM);
        vm.expectRevert(IncidentFeed.InsurerAlreadySet.selector);
        _registerInsurer(attackerPk, attackerPk);
    }

    function test_onlyAdminRegistersInsurer() public {
        vm.prank(makeAddr("someone"));
        vm.expectRevert(IncidentFeed.NotAdmin.selector);
        incidents.registerInsurer(insurerPk, KEM, hex"00");
    }

    function test_onlyOperatorPosts() public {
        vm.expectRevert(PQAuth.WrongKeyHash.selector);
        _post(REF, keccak256("env"), makerPk, makerPk);
        vm.expectRevert(PQAuth.InvalidPQSignature.selector);
        _post(REF, keccak256("env"), operatorPk, attackerPk);
        _post(REF, keccak256("env"), operatorPk, operatorPk);
        assertEq(incidents.incidentCount(), 1);
        IncidentFeed.Incident memory i = incidents.getIncident(REF);
        assertEq(i.machineId, MACHINE);
        assertEq(i.kind, 3);
    }

    function test_duplicateReportForSameTxReverts() public {
        _post(REF, keccak256("env"), operatorPk, operatorPk);
        vm.expectRevert(IncidentFeed.DuplicateReport.selector);
        _post(REF, keccak256("another env"), operatorPk, operatorPk);
    }

    function test_envelopeMustMatchStoredHash() public {
        bytes memory envelope = bytes("sealed report bytes");
        _post(REF, keccak256(envelope), operatorPk, operatorPk);
        assertTrue(incidents.matchesEnvelope(REF, envelope));
        assertFalse(incidents.matchesEnvelope(REF, bytes("tampered report bytes")));
        assertFalse(incidents.matchesEnvelope(keccak256("unknown"), envelope));
    }

    function test_invalidKindReverts() public {
        uint256 n = _nonce();
        uint256 d = _deadline();
        vm.expectRevert(IncidentFeed.InvalidKind.selector);
        incidents.postIncident(MACHINE, 9, bytes32(0), REF, URI, operatorPk, n, d, hex"00");
    }
}
