// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Test} from "forge-std/Test.sol";

/// Encodes exactly like the production contracts will (build prompt section 4):
/// abi.encode("BRONT", block.chainid, address(this), ACTION_TYPEHASH, ...params, nonce, deadline)
contract S8Encoder {
    bytes32 public constant APPROVE_RELEASE_TYPEHASH =
        keccak256("ApproveRelease(uint256 releaseId,uint8 role,uint256 nonce,uint256 deadline)");

    function encodeApproveRelease(uint256 releaseId, uint8 role, uint256 nonce, uint256 deadline)
        external
        view
        returns (bytes memory)
    {
        return abi.encode("BRONT", block.chainid, address(this), APPROVE_RELEASE_TYPEHASH, releaseId, role, nonce, deadline);
    }
}

/// Spike S8: the Solidity encoding must equal the TS encoding in ../test-vectors/s8-encoding.json.
contract S8EncodingTest is Test {
    function test_S8_encodingMatchesTsVector() public {
        string memory json = vm.readFile("../test-vectors/s8-encoding.json");
        uint256 chainId = vm.parseJsonUint(json, ".chainId");
        address verifying = vm.parseJsonAddress(json, ".verifyingContract");
        bytes memory expected = vm.parseJsonBytes(json, ".message");
        bytes32 expectedTypehash = vm.parseJsonBytes32(json, ".typehash");

        vm.chainId(chainId);
        deployCodeTo("S8Encoding.t.sol:S8Encoder", verifying);
        S8Encoder enc = S8Encoder(verifying);

        assertEq(enc.APPROVE_RELEASE_TYPEHASH(), expectedTypehash, "typehash");
        bytes memory got = enc.encodeApproveRelease(
            vm.parseJsonUint(json, ".releaseId"),
            uint8(vm.parseJsonUint(json, ".role")),
            vm.parseJsonUint(json, ".nonce"),
            vm.parseJsonUint(json, ".deadline")
        );
        assertEq(got, expected, "message bytes");
        assertEq(keccak256(got), vm.parseJsonBytes32(json, ".messageHash"), "message hash");
    }
}
