// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Test} from "forge-std/Test.sol";

/// LIVE test against QoreChain Diana's REAL pqcVerify precompile (no mock).
/// Calls a contract deployed on Diana, via `vm.rpc("diana", "eth_call", …)`, with a real ML-DSA-87
/// signature over a real BRONT PayService message (test-vectors/actions.json).
/// Target: PQProbe 0xd592a9d54fad6540f4103ecf11896c8755ec58bb (Phase 0 spike contract; same
/// staticcall + return-length pattern as PQAuth). Repointed to the deployed BRONT contracts in P2.
/// Why not a fork: forks don't carry the chain's native precompiles.
/// Run: BRONT_LIVE=1 forge test --match-path "test/live/*" -vv   (skipped otherwise; needs network)
contract LivePrecompileTest is Test {
    address constant PROBE = 0xD592a9D54FaD6540f4103ecf11896C8755Ec58bb;

    function _ethCall(bytes memory data) internal returns (bytes memory) {
        string memory params = string.concat(
            '[{"to":"', vm.toString(PROBE), '","data":"', vm.toString(data), '"},"latest"]'
        );
        return vm.rpc("diana", "eth_call", params);
    }

    function test_live_realMlDsaSignatureOnDiana() public {
        if (!vm.envOr("BRONT_LIVE", false)) vm.skip(true);
        string memory json = vm.readFile("../test-vectors/actions.json");
        bytes memory pk = vm.parseJsonBytes(json, ".machinePubkey");
        bytes memory message = vm.parseJsonBytes(json, ".actions[8].message"); // PayService
        bytes memory sig = vm.parseJsonBytes(json, ".actions[8].signature");
        assertEq(pk.length, 2592, "ML-DSA-87 public key size");
        assertEq(sig.length, 4627, "ML-DSA-87 signature size");

        bytes memory good = _ethCall(abi.encodeWithSignature("verify(bytes,bytes,bytes)", pk, sig, message));
        assertTrue(abi.decode(good, (bool)), "real signature must verify on Diana");

        message[message.length - 1] ^= 0x01;
        bytes memory bad = _ethCall(abi.encodeWithSignature("verify(bytes,bytes,bytes)", pk, sig, message));
        assertFalse(abi.decode(bad, (bool)), "tampered message must fail on Diana");
    }
}
