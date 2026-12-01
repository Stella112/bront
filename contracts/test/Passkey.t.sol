// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {BrontBase} from "./utils/BrontBase.sol";
import {MachineWallet} from "../src/MachineWallet.sol";
import {HardwareKeyRegistry} from "../src/HardwareKeyRegistry.sol";
import {PQAuth} from "../src/PQAuth.sol";
import {WebAuthn} from "@openzeppelin/contracts/utils/cryptography/WebAuthn.sol";
import {Base64} from "@openzeppelin/contracts/utils/Base64.sol";

/// Change order 10.3 — a machine with a hardware-bound passkey pays only with BOTH signatures (ML-DSA-87 + P-256).
/// Real P-256 signatures (Foundry signP256) in the WebAuthn format: authenticatorData ‖ sha256(clientDataJSON).
contract PasskeyTest is BrontBase {
    bytes32 constant PHONE = keccak256("phone-1");
    uint256 constant PASSKEY = 0xb1e55ed5eed; // TEST P-256 private key
    uint256 constant N = 0xFFFFFFFF00000000FFFFFFFFFFFFFFFFBCE6FAADA7179E84F3B9CAC2FC632551;
    bytes32 constant RP_ID_HASH = keccak256("bront.38-49-209-149.sslip.io"); // any 32 bytes for the test

    function setUp() public override {
        super.setUp();
        _approvedRelease(V1_3);
        _healthyProvider();
        _healthyMachine(PHONE);
    }

    function _bind(uint256 pk, bytes memory signer) internal {
        (uint256 x, uint256 y) = vm.publicKeyP256(pk);
        uint256 n = _nonce();
        uint256 d = _deadline();
        bytes memory mpk = _machinePk(PHONE);
        bytes memory m = abi.encode(DOMAIN, block.chainid, address(hwKeys), T_BIND_HARDWARE_KEY, PHONE, bytes32(x), bytes32(y), n, d);
        hwKeys.bindHardwareKey(PHONE, bytes32(x), bytes32(y), mpk, n, d, _sig(signer, m));
    }

    function _args(uint256 amount) internal returns (MachineWallet.PayArgs memory) {
        return MachineWallet.PayArgs(PHONE, PROVIDER, COMPUTE, V1_3, _manifest(V1_3), amount, _nonce(), _deadline());
    }

    /// A WebAuthn assertion as a browser + authenticator would produce it, over `challenge`.
    function _assert(uint256 pk, bytes memory challenge, bytes1 flags) internal view returns (WebAuthn.WebAuthnAuth memory a) {
        a.authenticatorData = abi.encodePacked(RP_ID_HASH, flags, uint32(1));
        a.clientDataJSON = string.concat(
            '{"type":"webauthn.get","challenge":"', Base64.encodeURL(challenge), '","origin":"https://bront.38-49-209-149.sslip.io"}'
        );
        a.typeIndex = 1;
        a.challengeIndex = 23;
        bytes32 digest = sha256(abi.encodePacked(a.authenticatorData, sha256(bytes(a.clientDataJSON))));
        (bytes32 r, bytes32 s) = vm.signP256(pk, digest);
        if (uint256(s) > N / 2) s = bytes32(N - uint256(s)); // low-s, as OZ P256 requires
        a.r = r;
        a.s = s;
        this; // view
    }

    function _payPasskey(MachineWallet.PayArgs memory a, WebAuthn.WebAuthnAuth memory auth) internal returns (bytes32) {
        bytes memory payMsg = _payMsgOf(a);
        bytes memory mpk = _machinePk(PHONE);
        return wallet.payServiceWithPasskey(a, mpk, _sig(mpk, payMsg), auth);
    }

    function test_bindNeedsMachineMlDsa() public {
        vm.expectRevert(PQAuth.InvalidPQSignature.selector);
        _bind(PASSKEY, attackerPk);
        _bind(PASSKEY, _machinePk(PHONE));
        (bool bound,,) = hwKeys.hardwareKey(PHONE);
        assertTrue(bound);
    }

    function test_cannotRebindWithoutMlDsa() public {
        _bind(PASSKEY, _machinePk(PHONE));
        (, bytes32 x0,) = hwKeys.hardwareKey(PHONE);
        vm.expectRevert(PQAuth.InvalidPQSignature.selector);
        _bind(0xbad5eed, attackerPk); // attacker tries to swap in its own passkey
        (, bytes32 x1,) = hwKeys.hardwareKey(PHONE);
        assertEq(x1, x0);
    }

    function test_revokedMachineCannotBind() public {
        _revokeMachine(PHONE);
        vm.expectRevert(HardwareKeyRegistry.MachineRevoked.selector);
        _bind(PASSKEY, _machinePk(PHONE));
    }

    function test_mlDsaOnlyPaymentRevertsHardwareKeyRequired() public {
        _bind(PASSKEY, _machinePk(PHONE));
        vm.expectRevert(MachineWallet.HardwareKeyRequired.selector);
        _pay(PHONE, 1e6);
    }

    function test_bothSignaturesPay() public {
        _bind(PASSKEY, _machinePk(PHONE));
        MachineWallet.PayArgs memory a = _args(1e6);
        bytes memory challenge = abi.encodePacked(keccak256(_payMsgOf(a)));
        bytes32 pid = _payPasskey(a, _assert(PASSKEY, challenge, 0x05)); // UP + UV
        assertEq(wallet.getPayment(pid).amount, 1e6);
        // UP alone is enough (biometric UV optional)
        MachineWallet.PayArgs memory b = _args(1e6);
        _payPasskey(b, _assert(PASSKEY, abi.encodePacked(keccak256(_payMsgOf(b))), 0x01));
    }

    function test_wrongPasskeyReverts() public {
        _bind(PASSKEY, _machinePk(PHONE));
        MachineWallet.PayArgs memory a = _args(1e6);
        bytes memory challenge = abi.encodePacked(keccak256(_payMsgOf(a)));
        WebAuthn.WebAuthnAuth memory auth = _assert(0xbad5eed, challenge, 0x05);
        vm.expectRevert(MachineWallet.InvalidHardwareSignature.selector);
        _payPasskey(a, auth);
    }

    function test_wrongChallengeReverts() public {
        _bind(PASSKEY, _machinePk(PHONE));
        MachineWallet.PayArgs memory a = _args(1e6);
        MachineWallet.PayArgs memory other = _args(2e6);
        // passkey signed a different payment
        bytes memory otherChallenge = abi.encodePacked(keccak256(_payMsgOf(other)));
        WebAuthn.WebAuthnAuth memory auth = _assert(PASSKEY, otherChallenge, 0x05);
        vm.expectRevert(MachineWallet.InvalidHardwareSignature.selector);
        _payPasskey(a, auth);
    }

    function test_missingUserPresenceReverts() public {
        _bind(PASSKEY, _machinePk(PHONE));
        MachineWallet.PayArgs memory a = _args(1e6);
        bytes memory challenge = abi.encodePacked(keccak256(_payMsgOf(a)));
        WebAuthn.WebAuthnAuth memory auth = _assert(PASSKEY, challenge, 0x04); // UV without UP
        vm.expectRevert(MachineWallet.InvalidHardwareSignature.selector);
        _payPasskey(a, auth);
    }

    function test_passkeyWithoutBoundKeyReverts() public {
        MachineWallet.PayArgs memory a = _args(1e6);
        bytes memory challenge = abi.encodePacked(keccak256(_payMsgOf(a)));
        WebAuthn.WebAuthnAuth memory auth = _assert(PASSKEY, challenge, 0x05);
        vm.expectRevert(MachineWallet.NoHardwareKey.selector);
        _payPasskey(a, auth);
    }

    function test_passkeyDoesNotReplaceMlDsa() public {
        _bind(PASSKEY, _machinePk(PHONE));
        MachineWallet.PayArgs memory a = _args(1e6);
        bytes memory payMsg = _payMsgOf(a);
        WebAuthn.WebAuthnAuth memory auth = _assert(PASSKEY, abi.encodePacked(keccak256(payMsg)), 0x05);
        bytes memory mpk = _machinePk(PHONE);
        vm.expectRevert(PQAuth.InvalidPQSignature.selector);
        wallet.payServiceWithPasskey(a, mpk, _sig(attackerPk, payMsg), auth);
    }

    /// gas of one on-chain P-256 (pure Solidity, OZ) + WebAuthn check, for LIMITS.md
    function test_passkeyPaymentGas() public {
        _bind(PASSKEY, _machinePk(PHONE));
        MachineWallet.PayArgs memory a = _args(1e6);
        bytes memory payMsg = _payMsgOf(a);
        WebAuthn.WebAuthnAuth memory auth = _assert(PASSKEY, abi.encodePacked(keccak256(payMsg)), 0x05);
        bytes memory mpk = _machinePk(PHONE);
        bytes memory sig = _sig(mpk, payMsg);
        uint256 g = gasleft();
        wallet.payServiceWithPasskey(a, mpk, sig, auth);
        emit log_named_uint("payServiceWithPasskey gas (mock ML-DSA, real P-256)", g - gasleft());
    }
}
