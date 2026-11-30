// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// @title PQProbe — Phase 0 spike S2/S4 contract (not part of the product)
/// @notice Calls QoreChain's pqcVerify (0x…0a01) and pqcKeyStatus (0x…0a02) precompiles from a contract.
/// Interfaces: docs.qorechain.io/developer-guide/evm-precompiles
///   pqcVerify(bytes pubkey, bytes signature, bytes message) returns (bool)            — ML-DSA-87 only
///   pqcKeyStatus(address) returns (bool registered, uint8 algorithmId, bytes pubkey, bool possessionProven)
/// Docs warn: an inactive precompile returns success with EMPTY data, so we check the return length.
contract PQProbe {
    address internal constant PQC_VERIFY = address(uint160(0x0A01));
    address internal constant PQC_KEY_STATUS = address(uint160(0x0A02));

    error PrecompileCallFailed();
    error PrecompileEmptyReturn();
    error InvalidPQSignature();

    event Verified(address indexed caller, bytes32 indexed messageHash, bool valid, uint256 gasUsed);

    uint256 public verifiedCount;

    function _pqcVerify(bytes calldata pubkey, bytes calldata sig, bytes calldata message) internal view returns (bool) {
        (bool ok, bytes memory ret) =
            PQC_VERIFY.staticcall(abi.encodeWithSignature("pqcVerify(bytes,bytes,bytes)", pubkey, sig, message));
        if (!ok) revert PrecompileCallFailed();
        if (ret.length < 32) revert PrecompileEmptyReturn();
        return abi.decode(ret, (bool));
    }

    /// Read-only check.
    function verify(bytes calldata pubkey, bytes calldata sig, bytes calldata message) external view returns (bool) {
        return _pqcVerify(pubkey, sig, message);
    }

    /// State-changing: records a valid signature, reverts on an invalid one (real on-chain revert for S2/S4).
    function verifyOrRevert(bytes calldata pubkey, bytes calldata sig, bytes calldata message) external {
        uint256 g = gasleft();
        bool valid = _pqcVerify(pubkey, sig, message);
        uint256 used = g - gasleft();
        if (!valid) revert InvalidPQSignature();
        verifiedCount++;
        emit Verified(msg.sender, keccak256(message), valid, used);
    }

    function keyStatus(address account)
        external
        view
        returns (bool registered, uint8 algorithmId, bytes memory pubkey, bool possessionProven)
    {
        (bool ok, bytes memory ret) = PQC_KEY_STATUS.staticcall(abi.encodeWithSignature("pqcKeyStatus(address)", account));
        if (!ok) revert PrecompileCallFailed();
        if (ret.length < 128) revert PrecompileEmptyReturn();
        return abi.decode(ret, (bool, uint8, bytes, bool));
    }
}
