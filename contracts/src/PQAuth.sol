// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// @title PQAuth — post-quantum authorisation base for BRONT
/// @notice Every sensitive BRONT action carries its own ML-DSA-87 signature, checked here with
///         QoreChain's pqcVerify precompile. The EVM transaction itself is classically signed
///         (the relayer's key); it can never forge an action because the action's ML-DSA
///         signature is verified on-chain.
/// @dev Precompile interface (docs.qorechain.io/developer-guide/evm-precompiles):
///        pqcVerify(bytes pubkey, bytes signature, bytes message) returns (bool)   at 0x…0a01
///      Docs warn that an inactive precompile returns success with EMPTY data, so the return
///      length is checked. Verified live on Diana in Phase 0 (spikes S2/S4, DEPLOYMENTS.md).
///      Message format (shared with packages/pq, proven byte-identical in spike S8):
///        abi.encode("BRONT", block.chainid, address(this), TYPEHASH, ...params[, nonce, deadline])
abstract contract PQAuth {
    /// 0x0000000000000000000000000000000000000A01 (written this way: a mixed-case literal fails the checksum rule)
    address internal constant PQC_VERIFY = address(uint160(0x0A01));
    string internal constant DOMAIN = "BRONT";

    /// signer key hash => nonce => used
    mapping(bytes32 => mapping(uint256 => bool)) public nonceUsed;

    error WrongKeyHash();
    error InvalidPQSignature();
    error PrecompileUnavailable();
    error NonceUsed(bytes32 signerKeyHash, uint256 nonce);
    error Expired(uint256 deadline);

    /// @dev Reverts unless keccak256(pubkey) == expectedHash and the ML-DSA-87 signature is valid.
    function _verifyPQ(bytes calldata pubkey, bytes32 expectedHash, bytes memory message, bytes calldata sig)
        internal
        view
    {
        if (keccak256(pubkey) != expectedHash) revert WrongKeyHash();
        (bool ok, bytes memory ret) =
            PQC_VERIFY.staticcall(abi.encodeWithSignature("pqcVerify(bytes,bytes,bytes)", pubkey, sig, message));
        if (!ok || ret.length < 32) revert PrecompileUnavailable();
        if (!abi.decode(ret, (bool))) revert InvalidPQSignature();
    }

    /// @dev Single-use nonce per signer key. Call before _verifyPQ (cheap checks first).
    function _useNonce(bytes32 signerKeyHash, uint256 nonce) internal {
        if (nonceUsed[signerKeyHash][nonce]) revert NonceUsed(signerKeyHash, nonce);
        nonceUsed[signerKeyHash][nonce] = true;
    }

    /// @dev Deadlines are block timestamps.
    function _checkDeadline(uint256 deadline) internal view {
        if (block.timestamp > deadline) revert Expired(deadline);
    }
}
