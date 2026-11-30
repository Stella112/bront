// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Test} from "forge-std/Test.sol";
import {PQAuth} from "../src/PQAuth.sol";
import {MockPQCVerify} from "./utils/BrontBase.sol";

contract PQAuthHarness is PQAuth {
    function check(bytes calldata pubkey, bytes32 keyHash, bytes calldata message, bytes calldata sig, uint256 nonce, uint256 deadline)
        external
    {
        _checkDeadline(deadline);
        _useNonce(keyHash, nonce);
        _verifyPQ(pubkey, keyHash, message, sig);
    }
}

contract AlwaysFalsePQC {
    fallback(bytes calldata) external returns (bytes memory) {
        return abi.encode(false);
    }
}

contract RevertingPQC {
    fallback(bytes calldata) external returns (bytes memory) {
        revert("down");
    }
}

contract PQAuthTest is Test {
    address constant PQC = address(uint160(0x0A01));
    PQAuthHarness h;
    bytes pk = bytes("TEST ML-DSA public key");
    bytes msg_ = bytes("BRONT action bytes");

    function setUp() public {
        vm.etch(PQC, type(MockPQCVerify).runtimeCode);
        vm.warp(1_800_000_000);
        h = new PQAuthHarness();
    }

    function _sig(bytes memory p, bytes memory m) internal pure returns (bytes memory) {
        return abi.encodePacked(keccak256(abi.encodePacked(p, m)));
    }

    function test_validSignaturePasses() public {
        h.check(pk, keccak256(pk), msg_, _sig(pk, msg_), 1, block.timestamp);
        assertTrue(h.nonceUsed(keccak256(pk), 1));
    }

    function test_tamperedMessageReverts() public {
        bytes memory sig = _sig(pk, msg_);
        vm.expectRevert(PQAuth.InvalidPQSignature.selector);
        h.check(pk, keccak256(pk), bytes("BRONT action bytez"), sig, 1, block.timestamp);
    }

    function test_wrongKeyHashReverts() public {
        vm.expectRevert(PQAuth.WrongKeyHash.selector);
        h.check(pk, keccak256("someone else's key"), msg_, _sig(pk, msg_), 1, block.timestamp);
    }

    function test_reusedNonceReverts() public {
        h.check(pk, keccak256(pk), msg_, _sig(pk, msg_), 7, block.timestamp);
        vm.expectRevert(abi.encodeWithSelector(PQAuth.NonceUsed.selector, keccak256(pk), 7));
        h.check(pk, keccak256(pk), msg_, _sig(pk, msg_), 7, block.timestamp);
    }

    function test_expiredDeadlineReverts() public {
        uint256 d = block.timestamp - 1;
        vm.expectRevert(abi.encodeWithSelector(PQAuth.Expired.selector, d));
        h.check(pk, keccak256(pk), msg_, _sig(pk, msg_), 1, d);
    }

    /// Fail closed: a precompile that answers `false` for everything must never authorise anything.
    function test_precompileReturningFalseReverts() public {
        vm.etch(PQC, type(AlwaysFalsePQC).runtimeCode);
        vm.expectRevert(PQAuth.InvalidPQSignature.selector);
        h.check(pk, keccak256(pk), msg_, _sig(pk, msg_), 1, block.timestamp);
    }

    /// Fail closed: a precompile that reverts must not be treated as valid either.
    function test_precompileRevertingReverts() public {
        vm.etch(PQC, type(RevertingPQC).runtimeCode);
        vm.expectRevert(PQAuth.PrecompileUnavailable.selector);
        h.check(pk, keccak256(pk), msg_, _sig(pk, msg_), 1, block.timestamp);
    }

    /// Docs: an inactive precompile returns success with empty data. Must not be read as "valid".
    function test_emptyPrecompileReturnReverts() public {
        vm.etch(PQC, bytes(""));
        vm.expectRevert(PQAuth.PrecompileUnavailable.selector);
        h.check(pk, keccak256(pk), msg_, _sig(pk, msg_), 1, block.timestamp);
    }
}
