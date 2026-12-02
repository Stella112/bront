// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20 ^0.8.24;

// lib/openzeppelin-contracts/utils/Errors.sol

// OpenZeppelin Contracts (last updated v5.1.0) (utils/Errors.sol)

/**
 * @dev Collection of common custom errors used in multiple contracts
 *
 * IMPORTANT: Backwards compatibility is not guaranteed in future versions of the library.
 * It is recommended to avoid relying on the error API for critical functionality.
 *
 * _Available since v5.1._
 */
library Errors {
    /**
     * @dev The ETH balance of the account is not enough to perform the operation.
     */
    error InsufficientBalance(uint256 balance, uint256 needed);

    /**
     * @dev A call to an address target failed. The target may have reverted.
     */
    error FailedCall();

    /**
     * @dev The deployment failed.
     */
    error FailedDeployment();

    /**
     * @dev A necessary precompile is missing.
     */
    error MissingPrecompile(address);
}

// lib/openzeppelin-contracts/utils/cryptography/Hashes.sol

// OpenZeppelin Contracts (last updated v5.3.0) (utils/cryptography/Hashes.sol)

/**
 * @dev Library of standard hash functions.
 *
 * _Available since v5.1._
 */
library Hashes {
    /**
     * @dev Commutative Keccak256 hash of a sorted pair of bytes32. Frequently used when working with merkle proofs.
     *
     * NOTE: Equivalent to the `standardNodeHash` in our https://github.com/OpenZeppelin/merkle-tree[JavaScript library].
     */
    function commutativeKeccak256(bytes32 a, bytes32 b) internal pure returns (bytes32) {
        return a < b ? efficientKeccak256(a, b) : efficientKeccak256(b, a);
    }

    /**
     * @dev Implementation of keccak256(abi.encode(a, b)) that doesn't allocate or expand memory.
     */
    function efficientKeccak256(bytes32 a, bytes32 b) internal pure returns (bytes32 value) {
        assembly ("memory-safe") {
            mstore(0x00, a)
            mstore(0x20, b)
            value := keccak256(0x00, 0x40)
        }
    }
}

// src/interfaces/IERC20.sol

/// Minimal ERC-20 interface (EIP-20: https://eips.ethereum.org/EIPS/eip-20).
interface IERC20 {
    function transfer(address to, uint256 amount) external returns (bool);
    function transferFrom(address from, address to, uint256 amount) external returns (bool);
    function balanceOf(address account) external view returns (uint256);
}

// src/PQAuth.sol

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

// lib/openzeppelin-contracts/utils/Panic.sol

// OpenZeppelin Contracts (last updated v5.1.0) (utils/Panic.sol)

/**
 * @dev Helper library for emitting standardized panic codes.
 *
 * ```solidity
 * contract Example {
 *      using Panic for uint256;
 *
 *      // Use any of the declared internal constants
 *      function foo() { Panic.GENERIC.panic(); }
 *
 *      // Alternatively
 *      function foo() { Panic.panic(Panic.GENERIC); }
 * }
 * ```
 *
 * Follows the list from https://github.com/ethereum/solidity/blob/v0.8.24/libsolutil/ErrorCodes.h[libsolutil].
 *
 * _Available since v5.1._
 */
// slither-disable-next-line unused-state
library Panic {
    /// @dev generic / unspecified error
    uint256 internal constant GENERIC = 0x00;
    /// @dev used by the assert() builtin
    uint256 internal constant ASSERT = 0x01;
    /// @dev arithmetic underflow or overflow
    uint256 internal constant UNDER_OVERFLOW = 0x11;
    /// @dev division or modulo by zero
    uint256 internal constant DIVISION_BY_ZERO = 0x12;
    /// @dev enum conversion error
    uint256 internal constant ENUM_CONVERSION_ERROR = 0x21;
    /// @dev invalid encoding in storage
    uint256 internal constant STORAGE_ENCODING_ERROR = 0x22;
    /// @dev empty array pop
    uint256 internal constant EMPTY_ARRAY_POP = 0x31;
    /// @dev array out of bounds access
    uint256 internal constant ARRAY_OUT_OF_BOUNDS = 0x32;
    /// @dev resource error (too large allocation or too large array)
    uint256 internal constant RESOURCE_ERROR = 0x41;
    /// @dev calling invalid internal function
    uint256 internal constant INVALID_INTERNAL_FUNCTION = 0x51;

    /// @dev Reverts with a panic code. Recommended to use with
    /// the internal constants with predefined codes.
    function panic(uint256 code) internal pure {
        assembly ("memory-safe") {
            mstore(0x00, 0x4e487b71)
            mstore(0x20, code)
            revert(0x1c, 0x24)
        }
    }
}

// lib/openzeppelin-contracts/utils/math/SafeCast.sol

// OpenZeppelin Contracts (last updated v5.6.0) (utils/math/SafeCast.sol)
// This file was procedurally generated from scripts/generate/templates/SafeCast.js.

/**
 * @dev Wrappers over Solidity's uintXX/intXX/bool casting operators with added overflow
 * checks.
 *
 * Downcasting from uint256/int256 in Solidity does not revert on overflow. This can
 * easily result in undesired exploitation or bugs, since developers usually
 * assume that overflows raise errors. `SafeCast` restores this intuition by
 * reverting the transaction when such an operation overflows.
 *
 * Using this library instead of the unchecked operations eliminates an entire
 * class of bugs, so it's recommended to use it always.
 */
library SafeCast {
    /**
     * @dev Value doesn't fit in a uint of `bits` size.
     */
    error SafeCastOverflowedUintDowncast(uint8 bits, uint256 value);

    /**
     * @dev An int value doesn't fit in a uint of `bits` size.
     */
    error SafeCastOverflowedIntToUint(int256 value);

    /**
     * @dev Value doesn't fit in an int of `bits` size.
     */
    error SafeCastOverflowedIntDowncast(uint8 bits, int256 value);

    /**
     * @dev A uint value doesn't fit in an int of `bits` size.
     */
    error SafeCastOverflowedUintToInt(uint256 value);

    /**
     * @dev Returns the downcasted uint248 from uint256, reverting on
     * overflow (when the input is greater than largest uint248).
     *
     * Counterpart to Solidity's `uint248` operator.
     *
     * Requirements:
     *
     * - input must fit into 248 bits
     */
    function toUint248(uint256 value) internal pure returns (uint248) {
        if (value > type(uint248).max) {
            revert SafeCastOverflowedUintDowncast(248, value);
        }
        return uint248(value);
    }

    /**
     * @dev Returns the downcasted uint240 from uint256, reverting on
     * overflow (when the input is greater than largest uint240).
     *
     * Counterpart to Solidity's `uint240` operator.
     *
     * Requirements:
     *
     * - input must fit into 240 bits
     */
    function toUint240(uint256 value) internal pure returns (uint240) {
        if (value > type(uint240).max) {
            revert SafeCastOverflowedUintDowncast(240, value);
        }
        return uint240(value);
    }

    /**
     * @dev Returns the downcasted uint232 from uint256, reverting on
     * overflow (when the input is greater than largest uint232).
     *
     * Counterpart to Solidity's `uint232` operator.
     *
     * Requirements:
     *
     * - input must fit into 232 bits
     */
    function toUint232(uint256 value) internal pure returns (uint232) {
        if (value > type(uint232).max) {
            revert SafeCastOverflowedUintDowncast(232, value);
        }
        return uint232(value);
    }

    /**
     * @dev Returns the downcasted uint224 from uint256, reverting on
     * overflow (when the input is greater than largest uint224).
     *
     * Counterpart to Solidity's `uint224` operator.
     *
     * Requirements:
     *
     * - input must fit into 224 bits
     */
    function toUint224(uint256 value) internal pure returns (uint224) {
        if (value > type(uint224).max) {
            revert SafeCastOverflowedUintDowncast(224, value);
        }
        return uint224(value);
    }

    /**
     * @dev Returns the downcasted uint216 from uint256, reverting on
     * overflow (when the input is greater than largest uint216).
     *
     * Counterpart to Solidity's `uint216` operator.
     *
     * Requirements:
     *
     * - input must fit into 216 bits
     */
    function toUint216(uint256 value) internal pure returns (uint216) {
        if (value > type(uint216).max) {
            revert SafeCastOverflowedUintDowncast(216, value);
        }
        return uint216(value);
    }

    /**
     * @dev Returns the downcasted uint208 from uint256, reverting on
     * overflow (when the input is greater than largest uint208).
     *
     * Counterpart to Solidity's `uint208` operator.
     *
     * Requirements:
     *
     * - input must fit into 208 bits
     */
    function toUint208(uint256 value) internal pure returns (uint208) {
        if (value > type(uint208).max) {
            revert SafeCastOverflowedUintDowncast(208, value);
        }
        return uint208(value);
    }

    /**
     * @dev Returns the downcasted uint200 from uint256, reverting on
     * overflow (when the input is greater than largest uint200).
     *
     * Counterpart to Solidity's `uint200` operator.
     *
     * Requirements:
     *
     * - input must fit into 200 bits
     */
    function toUint200(uint256 value) internal pure returns (uint200) {
        if (value > type(uint200).max) {
            revert SafeCastOverflowedUintDowncast(200, value);
        }
        return uint200(value);
    }

    /**
     * @dev Returns the downcasted uint192 from uint256, reverting on
     * overflow (when the input is greater than largest uint192).
     *
     * Counterpart to Solidity's `uint192` operator.
     *
     * Requirements:
     *
     * - input must fit into 192 bits
     */
    function toUint192(uint256 value) internal pure returns (uint192) {
        if (value > type(uint192).max) {
            revert SafeCastOverflowedUintDowncast(192, value);
        }
        return uint192(value);
    }

    /**
     * @dev Returns the downcasted uint184 from uint256, reverting on
     * overflow (when the input is greater than largest uint184).
     *
     * Counterpart to Solidity's `uint184` operator.
     *
     * Requirements:
     *
     * - input must fit into 184 bits
     */
    function toUint184(uint256 value) internal pure returns (uint184) {
        if (value > type(uint184).max) {
            revert SafeCastOverflowedUintDowncast(184, value);
        }
        return uint184(value);
    }

    /**
     * @dev Returns the downcasted uint176 from uint256, reverting on
     * overflow (when the input is greater than largest uint176).
     *
     * Counterpart to Solidity's `uint176` operator.
     *
     * Requirements:
     *
     * - input must fit into 176 bits
     */
    function toUint176(uint256 value) internal pure returns (uint176) {
        if (value > type(uint176).max) {
            revert SafeCastOverflowedUintDowncast(176, value);
        }
        return uint176(value);
    }

    /**
     * @dev Returns the downcasted uint168 from uint256, reverting on
     * overflow (when the input is greater than largest uint168).
     *
     * Counterpart to Solidity's `uint168` operator.
     *
     * Requirements:
     *
     * - input must fit into 168 bits
     */
    function toUint168(uint256 value) internal pure returns (uint168) {
        if (value > type(uint168).max) {
            revert SafeCastOverflowedUintDowncast(168, value);
        }
        return uint168(value);
    }

    /**
     * @dev Returns the downcasted uint160 from uint256, reverting on
     * overflow (when the input is greater than largest uint160).
     *
     * Counterpart to Solidity's `uint160` operator.
     *
     * Requirements:
     *
     * - input must fit into 160 bits
     */
    function toUint160(uint256 value) internal pure returns (uint160) {
        if (value > type(uint160).max) {
            revert SafeCastOverflowedUintDowncast(160, value);
        }
        return uint160(value);
    }

    /**
     * @dev Returns the downcasted uint152 from uint256, reverting on
     * overflow (when the input is greater than largest uint152).
     *
     * Counterpart to Solidity's `uint152` operator.
     *
     * Requirements:
     *
     * - input must fit into 152 bits
     */
    function toUint152(uint256 value) internal pure returns (uint152) {
        if (value > type(uint152).max) {
            revert SafeCastOverflowedUintDowncast(152, value);
        }
        return uint152(value);
    }

    /**
     * @dev Returns the downcasted uint144 from uint256, reverting on
     * overflow (when the input is greater than largest uint144).
     *
     * Counterpart to Solidity's `uint144` operator.
     *
     * Requirements:
     *
     * - input must fit into 144 bits
     */
    function toUint144(uint256 value) internal pure returns (uint144) {
        if (value > type(uint144).max) {
            revert SafeCastOverflowedUintDowncast(144, value);
        }
        return uint144(value);
    }

    /**
     * @dev Returns the downcasted uint136 from uint256, reverting on
     * overflow (when the input is greater than largest uint136).
     *
     * Counterpart to Solidity's `uint136` operator.
     *
     * Requirements:
     *
     * - input must fit into 136 bits
     */
    function toUint136(uint256 value) internal pure returns (uint136) {
        if (value > type(uint136).max) {
            revert SafeCastOverflowedUintDowncast(136, value);
        }
        return uint136(value);
    }

    /**
     * @dev Returns the downcasted uint128 from uint256, reverting on
     * overflow (when the input is greater than largest uint128).
     *
     * Counterpart to Solidity's `uint128` operator.
     *
     * Requirements:
     *
     * - input must fit into 128 bits
     */
    function toUint128(uint256 value) internal pure returns (uint128) {
        if (value > type(uint128).max) {
            revert SafeCastOverflowedUintDowncast(128, value);
        }
        return uint128(value);
    }

    /**
     * @dev Returns the downcasted uint120 from uint256, reverting on
     * overflow (when the input is greater than largest uint120).
     *
     * Counterpart to Solidity's `uint120` operator.
     *
     * Requirements:
     *
     * - input must fit into 120 bits
     */
    function toUint120(uint256 value) internal pure returns (uint120) {
        if (value > type(uint120).max) {
            revert SafeCastOverflowedUintDowncast(120, value);
        }
        return uint120(value);
    }

    /**
     * @dev Returns the downcasted uint112 from uint256, reverting on
     * overflow (when the input is greater than largest uint112).
     *
     * Counterpart to Solidity's `uint112` operator.
     *
     * Requirements:
     *
     * - input must fit into 112 bits
     */
    function toUint112(uint256 value) internal pure returns (uint112) {
        if (value > type(uint112).max) {
            revert SafeCastOverflowedUintDowncast(112, value);
        }
        return uint112(value);
    }

    /**
     * @dev Returns the downcasted uint104 from uint256, reverting on
     * overflow (when the input is greater than largest uint104).
     *
     * Counterpart to Solidity's `uint104` operator.
     *
     * Requirements:
     *
     * - input must fit into 104 bits
     */
    function toUint104(uint256 value) internal pure returns (uint104) {
        if (value > type(uint104).max) {
            revert SafeCastOverflowedUintDowncast(104, value);
        }
        return uint104(value);
    }

    /**
     * @dev Returns the downcasted uint96 from uint256, reverting on
     * overflow (when the input is greater than largest uint96).
     *
     * Counterpart to Solidity's `uint96` operator.
     *
     * Requirements:
     *
     * - input must fit into 96 bits
     */
    function toUint96(uint256 value) internal pure returns (uint96) {
        if (value > type(uint96).max) {
            revert SafeCastOverflowedUintDowncast(96, value);
        }
        return uint96(value);
    }

    /**
     * @dev Returns the downcasted uint88 from uint256, reverting on
     * overflow (when the input is greater than largest uint88).
     *
     * Counterpart to Solidity's `uint88` operator.
     *
     * Requirements:
     *
     * - input must fit into 88 bits
     */
    function toUint88(uint256 value) internal pure returns (uint88) {
        if (value > type(uint88).max) {
            revert SafeCastOverflowedUintDowncast(88, value);
        }
        return uint88(value);
    }

    /**
     * @dev Returns the downcasted uint80 from uint256, reverting on
     * overflow (when the input is greater than largest uint80).
     *
     * Counterpart to Solidity's `uint80` operator.
     *
     * Requirements:
     *
     * - input must fit into 80 bits
     */
    function toUint80(uint256 value) internal pure returns (uint80) {
        if (value > type(uint80).max) {
            revert SafeCastOverflowedUintDowncast(80, value);
        }
        return uint80(value);
    }

    /**
     * @dev Returns the downcasted uint72 from uint256, reverting on
     * overflow (when the input is greater than largest uint72).
     *
     * Counterpart to Solidity's `uint72` operator.
     *
     * Requirements:
     *
     * - input must fit into 72 bits
     */
    function toUint72(uint256 value) internal pure returns (uint72) {
        if (value > type(uint72).max) {
            revert SafeCastOverflowedUintDowncast(72, value);
        }
        return uint72(value);
    }

    /**
     * @dev Returns the downcasted uint64 from uint256, reverting on
     * overflow (when the input is greater than largest uint64).
     *
     * Counterpart to Solidity's `uint64` operator.
     *
     * Requirements:
     *
     * - input must fit into 64 bits
     */
    function toUint64(uint256 value) internal pure returns (uint64) {
        if (value > type(uint64).max) {
            revert SafeCastOverflowedUintDowncast(64, value);
        }
        return uint64(value);
    }

    /**
     * @dev Returns the downcasted uint56 from uint256, reverting on
     * overflow (when the input is greater than largest uint56).
     *
     * Counterpart to Solidity's `uint56` operator.
     *
     * Requirements:
     *
     * - input must fit into 56 bits
     */
    function toUint56(uint256 value) internal pure returns (uint56) {
        if (value > type(uint56).max) {
            revert SafeCastOverflowedUintDowncast(56, value);
        }
        return uint56(value);
    }

    /**
     * @dev Returns the downcasted uint48 from uint256, reverting on
     * overflow (when the input is greater than largest uint48).
     *
     * Counterpart to Solidity's `uint48` operator.
     *
     * Requirements:
     *
     * - input must fit into 48 bits
     */
    function toUint48(uint256 value) internal pure returns (uint48) {
        if (value > type(uint48).max) {
            revert SafeCastOverflowedUintDowncast(48, value);
        }
        return uint48(value);
    }

    /**
     * @dev Returns the downcasted uint40 from uint256, reverting on
     * overflow (when the input is greater than largest uint40).
     *
     * Counterpart to Solidity's `uint40` operator.
     *
     * Requirements:
     *
     * - input must fit into 40 bits
     */
    function toUint40(uint256 value) internal pure returns (uint40) {
        if (value > type(uint40).max) {
            revert SafeCastOverflowedUintDowncast(40, value);
        }
        return uint40(value);
    }

    /**
     * @dev Returns the downcasted uint32 from uint256, reverting on
     * overflow (when the input is greater than largest uint32).
     *
     * Counterpart to Solidity's `uint32` operator.
     *
     * Requirements:
     *
     * - input must fit into 32 bits
     */
    function toUint32(uint256 value) internal pure returns (uint32) {
        if (value > type(uint32).max) {
            revert SafeCastOverflowedUintDowncast(32, value);
        }
        return uint32(value);
    }

    /**
     * @dev Returns the downcasted uint24 from uint256, reverting on
     * overflow (when the input is greater than largest uint24).
     *
     * Counterpart to Solidity's `uint24` operator.
     *
     * Requirements:
     *
     * - input must fit into 24 bits
     */
    function toUint24(uint256 value) internal pure returns (uint24) {
        if (value > type(uint24).max) {
            revert SafeCastOverflowedUintDowncast(24, value);
        }
        return uint24(value);
    }

    /**
     * @dev Returns the downcasted uint16 from uint256, reverting on
     * overflow (when the input is greater than largest uint16).
     *
     * Counterpart to Solidity's `uint16` operator.
     *
     * Requirements:
     *
     * - input must fit into 16 bits
     */
    function toUint16(uint256 value) internal pure returns (uint16) {
        if (value > type(uint16).max) {
            revert SafeCastOverflowedUintDowncast(16, value);
        }
        return uint16(value);
    }

    /**
     * @dev Returns the downcasted uint8 from uint256, reverting on
     * overflow (when the input is greater than largest uint8).
     *
     * Counterpart to Solidity's `uint8` operator.
     *
     * Requirements:
     *
     * - input must fit into 8 bits
     */
    function toUint8(uint256 value) internal pure returns (uint8) {
        if (value > type(uint8).max) {
            revert SafeCastOverflowedUintDowncast(8, value);
        }
        return uint8(value);
    }

    /**
     * @dev Converts a signed int256 into an unsigned uint256.
     *
     * Requirements:
     *
     * - input must be greater than or equal to 0.
     */
    function toUint256(int256 value) internal pure returns (uint256) {
        if (value < 0) {
            revert SafeCastOverflowedIntToUint(value);
        }
        return uint256(value);
    }

    /**
     * @dev Returns the downcasted int248 from int256, reverting on
     * overflow (when the input is less than smallest int248 or
     * greater than largest int248).
     *
     * Counterpart to Solidity's `int248` operator.
     *
     * Requirements:
     *
     * - input must fit into 248 bits
     */
    function toInt248(int256 value) internal pure returns (int248 downcasted) {
        downcasted = int248(value);
        if (downcasted != value) {
            revert SafeCastOverflowedIntDowncast(248, value);
        }
    }

    /**
     * @dev Returns the downcasted int240 from int256, reverting on
     * overflow (when the input is less than smallest int240 or
     * greater than largest int240).
     *
     * Counterpart to Solidity's `int240` operator.
     *
     * Requirements:
     *
     * - input must fit into 240 bits
     */
    function toInt240(int256 value) internal pure returns (int240 downcasted) {
        downcasted = int240(value);
        if (downcasted != value) {
            revert SafeCastOverflowedIntDowncast(240, value);
        }
    }

    /**
     * @dev Returns the downcasted int232 from int256, reverting on
     * overflow (when the input is less than smallest int232 or
     * greater than largest int232).
     *
     * Counterpart to Solidity's `int232` operator.
     *
     * Requirements:
     *
     * - input must fit into 232 bits
     */
    function toInt232(int256 value) internal pure returns (int232 downcasted) {
        downcasted = int232(value);
        if (downcasted != value) {
            revert SafeCastOverflowedIntDowncast(232, value);
        }
    }

    /**
     * @dev Returns the downcasted int224 from int256, reverting on
     * overflow (when the input is less than smallest int224 or
     * greater than largest int224).
     *
     * Counterpart to Solidity's `int224` operator.
     *
     * Requirements:
     *
     * - input must fit into 224 bits
     */
    function toInt224(int256 value) internal pure returns (int224 downcasted) {
        downcasted = int224(value);
        if (downcasted != value) {
            revert SafeCastOverflowedIntDowncast(224, value);
        }
    }

    /**
     * @dev Returns the downcasted int216 from int256, reverting on
     * overflow (when the input is less than smallest int216 or
     * greater than largest int216).
     *
     * Counterpart to Solidity's `int216` operator.
     *
     * Requirements:
     *
     * - input must fit into 216 bits
     */
    function toInt216(int256 value) internal pure returns (int216 downcasted) {
        downcasted = int216(value);
        if (downcasted != value) {
            revert SafeCastOverflowedIntDowncast(216, value);
        }
    }

    /**
     * @dev Returns the downcasted int208 from int256, reverting on
     * overflow (when the input is less than smallest int208 or
     * greater than largest int208).
     *
     * Counterpart to Solidity's `int208` operator.
     *
     * Requirements:
     *
     * - input must fit into 208 bits
     */
    function toInt208(int256 value) internal pure returns (int208 downcasted) {
        downcasted = int208(value);
        if (downcasted != value) {
            revert SafeCastOverflowedIntDowncast(208, value);
        }
    }

    /**
     * @dev Returns the downcasted int200 from int256, reverting on
     * overflow (when the input is less than smallest int200 or
     * greater than largest int200).
     *
     * Counterpart to Solidity's `int200` operator.
     *
     * Requirements:
     *
     * - input must fit into 200 bits
     */
    function toInt200(int256 value) internal pure returns (int200 downcasted) {
        downcasted = int200(value);
        if (downcasted != value) {
            revert SafeCastOverflowedIntDowncast(200, value);
        }
    }

    /**
     * @dev Returns the downcasted int192 from int256, reverting on
     * overflow (when the input is less than smallest int192 or
     * greater than largest int192).
     *
     * Counterpart to Solidity's `int192` operator.
     *
     * Requirements:
     *
     * - input must fit into 192 bits
     */
    function toInt192(int256 value) internal pure returns (int192 downcasted) {
        downcasted = int192(value);
        if (downcasted != value) {
            revert SafeCastOverflowedIntDowncast(192, value);
        }
    }

    /**
     * @dev Returns the downcasted int184 from int256, reverting on
     * overflow (when the input is less than smallest int184 or
     * greater than largest int184).
     *
     * Counterpart to Solidity's `int184` operator.
     *
     * Requirements:
     *
     * - input must fit into 184 bits
     */
    function toInt184(int256 value) internal pure returns (int184 downcasted) {
        downcasted = int184(value);
        if (downcasted != value) {
            revert SafeCastOverflowedIntDowncast(184, value);
        }
    }

    /**
     * @dev Returns the downcasted int176 from int256, reverting on
     * overflow (when the input is less than smallest int176 or
     * greater than largest int176).
     *
     * Counterpart to Solidity's `int176` operator.
     *
     * Requirements:
     *
     * - input must fit into 176 bits
     */
    function toInt176(int256 value) internal pure returns (int176 downcasted) {
        downcasted = int176(value);
        if (downcasted != value) {
            revert SafeCastOverflowedIntDowncast(176, value);
        }
    }

    /**
     * @dev Returns the downcasted int168 from int256, reverting on
     * overflow (when the input is less than smallest int168 or
     * greater than largest int168).
     *
     * Counterpart to Solidity's `int168` operator.
     *
     * Requirements:
     *
     * - input must fit into 168 bits
     */
    function toInt168(int256 value) internal pure returns (int168 downcasted) {
        downcasted = int168(value);
        if (downcasted != value) {
            revert SafeCastOverflowedIntDowncast(168, value);
        }
    }

    /**
     * @dev Returns the downcasted int160 from int256, reverting on
     * overflow (when the input is less than smallest int160 or
     * greater than largest int160).
     *
     * Counterpart to Solidity's `int160` operator.
     *
     * Requirements:
     *
     * - input must fit into 160 bits
     */
    function toInt160(int256 value) internal pure returns (int160 downcasted) {
        downcasted = int160(value);
        if (downcasted != value) {
            revert SafeCastOverflowedIntDowncast(160, value);
        }
    }

    /**
     * @dev Returns the downcasted int152 from int256, reverting on
     * overflow (when the input is less than smallest int152 or
     * greater than largest int152).
     *
     * Counterpart to Solidity's `int152` operator.
     *
     * Requirements:
     *
     * - input must fit into 152 bits
     */
    function toInt152(int256 value) internal pure returns (int152 downcasted) {
        downcasted = int152(value);
        if (downcasted != value) {
            revert SafeCastOverflowedIntDowncast(152, value);
        }
    }

    /**
     * @dev Returns the downcasted int144 from int256, reverting on
     * overflow (when the input is less than smallest int144 or
     * greater than largest int144).
     *
     * Counterpart to Solidity's `int144` operator.
     *
     * Requirements:
     *
     * - input must fit into 144 bits
     */
    function toInt144(int256 value) internal pure returns (int144 downcasted) {
        downcasted = int144(value);
        if (downcasted != value) {
            revert SafeCastOverflowedIntDowncast(144, value);
        }
    }

    /**
     * @dev Returns the downcasted int136 from int256, reverting on
     * overflow (when the input is less than smallest int136 or
     * greater than largest int136).
     *
     * Counterpart to Solidity's `int136` operator.
     *
     * Requirements:
     *
     * - input must fit into 136 bits
     */
    function toInt136(int256 value) internal pure returns (int136 downcasted) {
        downcasted = int136(value);
        if (downcasted != value) {
            revert SafeCastOverflowedIntDowncast(136, value);
        }
    }

    /**
     * @dev Returns the downcasted int128 from int256, reverting on
     * overflow (when the input is less than smallest int128 or
     * greater than largest int128).
     *
     * Counterpart to Solidity's `int128` operator.
     *
     * Requirements:
     *
     * - input must fit into 128 bits
     */
    function toInt128(int256 value) internal pure returns (int128 downcasted) {
        downcasted = int128(value);
        if (downcasted != value) {
            revert SafeCastOverflowedIntDowncast(128, value);
        }
    }

    /**
     * @dev Returns the downcasted int120 from int256, reverting on
     * overflow (when the input is less than smallest int120 or
     * greater than largest int120).
     *
     * Counterpart to Solidity's `int120` operator.
     *
     * Requirements:
     *
     * - input must fit into 120 bits
     */
    function toInt120(int256 value) internal pure returns (int120 downcasted) {
        downcasted = int120(value);
        if (downcasted != value) {
            revert SafeCastOverflowedIntDowncast(120, value);
        }
    }

    /**
     * @dev Returns the downcasted int112 from int256, reverting on
     * overflow (when the input is less than smallest int112 or
     * greater than largest int112).
     *
     * Counterpart to Solidity's `int112` operator.
     *
     * Requirements:
     *
     * - input must fit into 112 bits
     */
    function toInt112(int256 value) internal pure returns (int112 downcasted) {
        downcasted = int112(value);
        if (downcasted != value) {
            revert SafeCastOverflowedIntDowncast(112, value);
        }
    }

    /**
     * @dev Returns the downcasted int104 from int256, reverting on
     * overflow (when the input is less than smallest int104 or
     * greater than largest int104).
     *
     * Counterpart to Solidity's `int104` operator.
     *
     * Requirements:
     *
     * - input must fit into 104 bits
     */
    function toInt104(int256 value) internal pure returns (int104 downcasted) {
        downcasted = int104(value);
        if (downcasted != value) {
            revert SafeCastOverflowedIntDowncast(104, value);
        }
    }

    /**
     * @dev Returns the downcasted int96 from int256, reverting on
     * overflow (when the input is less than smallest int96 or
     * greater than largest int96).
     *
     * Counterpart to Solidity's `int96` operator.
     *
     * Requirements:
     *
     * - input must fit into 96 bits
     */
    function toInt96(int256 value) internal pure returns (int96 downcasted) {
        downcasted = int96(value);
        if (downcasted != value) {
            revert SafeCastOverflowedIntDowncast(96, value);
        }
    }

    /**
     * @dev Returns the downcasted int88 from int256, reverting on
     * overflow (when the input is less than smallest int88 or
     * greater than largest int88).
     *
     * Counterpart to Solidity's `int88` operator.
     *
     * Requirements:
     *
     * - input must fit into 88 bits
     */
    function toInt88(int256 value) internal pure returns (int88 downcasted) {
        downcasted = int88(value);
        if (downcasted != value) {
            revert SafeCastOverflowedIntDowncast(88, value);
        }
    }

    /**
     * @dev Returns the downcasted int80 from int256, reverting on
     * overflow (when the input is less than smallest int80 or
     * greater than largest int80).
     *
     * Counterpart to Solidity's `int80` operator.
     *
     * Requirements:
     *
     * - input must fit into 80 bits
     */
    function toInt80(int256 value) internal pure returns (int80 downcasted) {
        downcasted = int80(value);
        if (downcasted != value) {
            revert SafeCastOverflowedIntDowncast(80, value);
        }
    }

    /**
     * @dev Returns the downcasted int72 from int256, reverting on
     * overflow (when the input is less than smallest int72 or
     * greater than largest int72).
     *
     * Counterpart to Solidity's `int72` operator.
     *
     * Requirements:
     *
     * - input must fit into 72 bits
     */
    function toInt72(int256 value) internal pure returns (int72 downcasted) {
        downcasted = int72(value);
        if (downcasted != value) {
            revert SafeCastOverflowedIntDowncast(72, value);
        }
    }

    /**
     * @dev Returns the downcasted int64 from int256, reverting on
     * overflow (when the input is less than smallest int64 or
     * greater than largest int64).
     *
     * Counterpart to Solidity's `int64` operator.
     *
     * Requirements:
     *
     * - input must fit into 64 bits
     */
    function toInt64(int256 value) internal pure returns (int64 downcasted) {
        downcasted = int64(value);
        if (downcasted != value) {
            revert SafeCastOverflowedIntDowncast(64, value);
        }
    }

    /**
     * @dev Returns the downcasted int56 from int256, reverting on
     * overflow (when the input is less than smallest int56 or
     * greater than largest int56).
     *
     * Counterpart to Solidity's `int56` operator.
     *
     * Requirements:
     *
     * - input must fit into 56 bits
     */
    function toInt56(int256 value) internal pure returns (int56 downcasted) {
        downcasted = int56(value);
        if (downcasted != value) {
            revert SafeCastOverflowedIntDowncast(56, value);
        }
    }

    /**
     * @dev Returns the downcasted int48 from int256, reverting on
     * overflow (when the input is less than smallest int48 or
     * greater than largest int48).
     *
     * Counterpart to Solidity's `int48` operator.
     *
     * Requirements:
     *
     * - input must fit into 48 bits
     */
    function toInt48(int256 value) internal pure returns (int48 downcasted) {
        downcasted = int48(value);
        if (downcasted != value) {
            revert SafeCastOverflowedIntDowncast(48, value);
        }
    }

    /**
     * @dev Returns the downcasted int40 from int256, reverting on
     * overflow (when the input is less than smallest int40 or
     * greater than largest int40).
     *
     * Counterpart to Solidity's `int40` operator.
     *
     * Requirements:
     *
     * - input must fit into 40 bits
     */
    function toInt40(int256 value) internal pure returns (int40 downcasted) {
        downcasted = int40(value);
        if (downcasted != value) {
            revert SafeCastOverflowedIntDowncast(40, value);
        }
    }

    /**
     * @dev Returns the downcasted int32 from int256, reverting on
     * overflow (when the input is less than smallest int32 or
     * greater than largest int32).
     *
     * Counterpart to Solidity's `int32` operator.
     *
     * Requirements:
     *
     * - input must fit into 32 bits
     */
    function toInt32(int256 value) internal pure returns (int32 downcasted) {
        downcasted = int32(value);
        if (downcasted != value) {
            revert SafeCastOverflowedIntDowncast(32, value);
        }
    }

    /**
     * @dev Returns the downcasted int24 from int256, reverting on
     * overflow (when the input is less than smallest int24 or
     * greater than largest int24).
     *
     * Counterpart to Solidity's `int24` operator.
     *
     * Requirements:
     *
     * - input must fit into 24 bits
     */
    function toInt24(int256 value) internal pure returns (int24 downcasted) {
        downcasted = int24(value);
        if (downcasted != value) {
            revert SafeCastOverflowedIntDowncast(24, value);
        }
    }

    /**
     * @dev Returns the downcasted int16 from int256, reverting on
     * overflow (when the input is less than smallest int16 or
     * greater than largest int16).
     *
     * Counterpart to Solidity's `int16` operator.
     *
     * Requirements:
     *
     * - input must fit into 16 bits
     */
    function toInt16(int256 value) internal pure returns (int16 downcasted) {
        downcasted = int16(value);
        if (downcasted != value) {
            revert SafeCastOverflowedIntDowncast(16, value);
        }
    }

    /**
     * @dev Returns the downcasted int8 from int256, reverting on
     * overflow (when the input is less than smallest int8 or
     * greater than largest int8).
     *
     * Counterpart to Solidity's `int8` operator.
     *
     * Requirements:
     *
     * - input must fit into 8 bits
     */
    function toInt8(int256 value) internal pure returns (int8 downcasted) {
        downcasted = int8(value);
        if (downcasted != value) {
            revert SafeCastOverflowedIntDowncast(8, value);
        }
    }

    /**
     * @dev Converts an unsigned uint256 into a signed int256.
     *
     * Requirements:
     *
     * - input must be less than or equal to maxInt256.
     */
    function toInt256(uint256 value) internal pure returns (int256) {
        // Note: Unsafe cast below is okay because `type(int256).max` is guaranteed to be positive
        if (value > uint256(type(int256).max)) {
            revert SafeCastOverflowedUintToInt(value);
        }
        return int256(value);
    }

    /**
     * @dev Cast a boolean (false or true) to a uint256 (0 or 1) with no jump.
     */
    function toUint(bool b) internal pure returns (uint256 u) {
        assembly ("memory-safe") {
            u := iszero(iszero(b))
        }
    }
}

// lib/openzeppelin-contracts/utils/Base64.sol

// OpenZeppelin Contracts (last updated v5.6.0) (utils/Base64.sol)

/**
 * @dev Provides a set of functions to operate with Base64 strings.
 */
library Base64 {
    using SafeCast for bool;

    error InvalidBase64Char(bytes1);

    /**
     * @dev Converts a `bytes` to its Base64 `string` representation.
     */
    function encode(bytes memory data) internal pure returns (string memory) {
        return string(_encode(data, false));
    }

    /**
     * @dev Converts a `bytes` to its Base64Url `string` representation.
     * Output is not padded with `=` as specified in https://www.rfc-editor.org/rfc/rfc4648[rfc4648].
     */
    function encodeURL(bytes memory data) internal pure returns (string memory) {
        return string(_encode(data, true));
    }

    /**
     * @dev Converts a Base64 `string` to the `bytes` it represents.
     *
     * * Supports padded and unpadded inputs.
     * * Supports both encoding ({encode} and {encodeURL}) seamlessly.
     * * Reverts with {InvalidBase64Char} if the input contains an invalid character.
     */
    function decode(string memory data) internal pure returns (bytes memory) {
        return _decode(bytes(data));
    }

    /**
     * @dev Internal table-agnostic encoding
     *
     * Padding is enabled when using the Base64 table, and disabled when using the Base64Url table.
     * See sections 4 and 5 of https://datatracker.ietf.org/doc/html/rfc4648
     */
    function _encode(bytes memory data, bool urlAndFilenameSafe) private pure returns (bytes memory result) {
        /**
         * Inspired by Brecht Devos (Brechtpd) implementation - MIT license
         * https://github.com/Brechtpd/base64/blob/e78d9fd951e7b0977ddca77d92dc85183770daf4/base64.sol
         */
        if (data.length == 0) return "";

        // Padding is enabled by default, but disabled when the "urlAndFilenameSafe" alphabet is used
        //
        // If padding is enabled, the final length should be `bytes` data length divided by 3 rounded up and then
        // multiplied by 4 so that it leaves room for padding the last chunk
        // - `data.length + 2`  -> Prepare for division rounding up
        // - `/ 3`              -> Number of 3-bytes chunks (rounded up)
        // - `4 *`              -> 4 characters for each chunk
        // This is equivalent to: 4 * Math.ceil(data.length / 3)
        //
        // If padding is disabled, the final length should be `bytes` data length multiplied by 4/3 rounded up as
        // opposed to when padding is required to fill the last chunk.
        // - `4 * data.length`  -> 4 characters for each chunk
        // - ` + 2`             -> Prepare for division rounding up
        // - `/ 3`              -> Number of 3-bytes chunks (rounded up)
        // This is equivalent to: Math.ceil((4 * data.length) / 3)
        uint256 resultLength = urlAndFilenameSafe ? (4 * data.length + 2) / 3 : 4 * ((data.length + 2) / 3);

        assembly ("memory-safe") {
            result := mload(0x40)

            // Store the encoding table in the scratch space (and fmp ptr) to avoid memory allocation
            //
            // Base64    (ascii)  A B C D E F G H I J K L M N O P Q R S T U V W X Y Z a b c d e f g h i j k l m n o p q r s t u v w x y z 0 1 2 3 4 5 6 7 8 9 + /
            // Base64    (hex)   4142434445464748494a4b4c4d4e4f505152535455565758595a6162636465666768696a6b6c6d6e6f707172737475767778797a303132333435363738392b2f
            // Base64Url (ascii)  A B C D E F G H I J K L M N O P Q R S T U V W X Y Z a b c d e f g h i j k l m n o p q r s t u v w x y z 0 1 2 3 4 5 6 7 8 9 - _
            // Base64Url (hex)   4142434445464748494a4b4c4d4e4f505152535455565758595a6162636465666768696a6b6c6d6e6f707172737475767778797a303132333435363738392d5f
            // xor       (hex)   00000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000670
            mstore(0x1f, "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdef")
            mstore(0x3f, xor("ghijklmnopqrstuvwxyz0123456789+/", mul(urlAndFilenameSafe, 0x670)))

            // Prepare result pointer, jump over length
            let resultPtr := add(result, 0x20)
            let resultEnd := add(resultPtr, resultLength)
            let dataPtr := data
            let endPtr := add(data, mload(data))

            // In some cases, the last iteration will read bytes after the end of the data. We cache the value, and
            // set it to zero to make sure no dirty bytes are read in that section.
            let afterPtr := add(endPtr, 0x20)
            let afterCache := mload(afterPtr)
            mstore(afterPtr, 0x00)

            // Run over the input, 3 bytes at a time
            for {} lt(dataPtr, endPtr) {} {
                // Advance 3 bytes
                dataPtr := add(dataPtr, 3)
                let input := mload(dataPtr)

                // To write each character, shift the 3 byte (24 bits) chunk
                // 4 times in blocks of 6 bits for each character (18, 12, 6, 0)
                // and apply logical AND with 0x3F to bitmask the least significant 6 bits.
                // Use this as an index into the lookup table, mload an entire word
                // so the desired character is in the least significant byte, and
                // mstore8 this least significant byte into the result and continue.
                mstore8(resultPtr, mload(and(shr(18, input), 0x3F)))
                resultPtr := add(resultPtr, 1) // Advance
                mstore8(resultPtr, mload(and(shr(12, input), 0x3F)))
                resultPtr := add(resultPtr, 1) // Advance
                mstore8(resultPtr, mload(and(shr(6, input), 0x3F)))
                resultPtr := add(resultPtr, 1) // Advance
                mstore8(resultPtr, mload(and(input, 0x3F)))
                resultPtr := add(resultPtr, 1) // Advance
            }

            // Reset the value that was cached
            mstore(afterPtr, afterCache)

            if iszero(urlAndFilenameSafe) {
                // When data `bytes` is not exactly 3 bytes long
                // it is padded with `=` characters at the end
                switch mod(mload(data), 3)
                case 1 {
                    mstore8(sub(resultPtr, 1), 0x3d)
                    mstore8(sub(resultPtr, 2), 0x3d)
                }
                case 2 {
                    mstore8(sub(resultPtr, 1), 0x3d)
                }
            }

            // Store result length and update FMP to reserve allocated space
            mstore(result, resultLength)
            mstore(0x40, resultEnd)
        }
    }

    /**
     * @dev Internal decoding
     */
    function _decode(bytes memory data) private pure returns (bytes memory result) {
        bytes4 errorSelector = InvalidBase64Char.selector;

        uint256 dataLength = data.length;
        if (dataLength == 0) return "";

        uint256 resultLength = (dataLength / 4) * 3;
        if (dataLength % 4 == 0) {
            resultLength -= (data[dataLength - 1] == "=").toUint() + (data[dataLength - 2] == "=").toUint();
        } else {
            resultLength += (dataLength % 4) - 1;
        }

        assembly ("memory-safe") {
            result := mload(0x40)

            // Temporarily store the reverse lookup table between in memory. This spans from 0x00 to 0x50, Using:
            // - all 64bytes of scratch space
            // - part of the FMP (at location 0x40)
            mstore(0x30, 0x2425262728292a2b2c2d2e2f30313233)
            mstore(0x20, 0x0a0b0c0d0e0f10111213141516171819ffffffff3fff1a1b1c1d1e1f20212223)
            mstore(0x00, 0x3eff3eff3f3435363738393a3b3c3dffffff00ffffff00010203040506070809)

            // Prepare result pointer, jump over length
            let dataPtr := data
            let resultPtr := add(result, 0x20)
            let endPtr := add(resultPtr, resultLength)

            // In some cases, the last iteration will read bytes after the end of the data. We cache the value, and
            // set it to "==" (fake padding) to make sure no dirty bytes are read in that section.
            let afterPtr := add(add(data, 0x20), dataLength)
            let afterCache := mload(afterPtr)
            mstore(afterPtr, shl(240, 0x3d3d))

            // loop while not everything is decoded
            for {} lt(resultPtr, endPtr) {} {
                dataPtr := add(dataPtr, 4)

                // Read a 4 bytes chunk of data
                let input := mload(dataPtr)

                // Decode each byte in the chunk as a 6 bit block, and align them to form a block of 3 bytes
                let a := sub(byte(28, input), 43)
                // slither-disable-next-line incorrect-shift
                if iszero(and(shl(a, 1), 0xffffffd0ffffffc47ff5)) {
                    mstore(0, errorSelector)
                    mstore(4, shl(248, add(a, 43)))
                    revert(0, 0x24)
                }
                let b := sub(byte(29, input), 43)
                // slither-disable-next-line incorrect-shift
                if iszero(and(shl(b, 1), 0xffffffd0ffffffc47ff5)) {
                    mstore(0, errorSelector)
                    mstore(4, shl(248, add(b, 43)))
                    revert(0, 0x24)
                }
                let c := sub(byte(30, input), 43)
                // slither-disable-next-line incorrect-shift
                if iszero(and(shl(c, 1), 0xffffffd0ffffffc47ff5)) {
                    mstore(0, errorSelector)
                    mstore(4, shl(248, add(c, 43)))
                    revert(0, 0x24)
                }
                let d := sub(byte(31, input), 43)
                // slither-disable-next-line incorrect-shift
                if iszero(and(shl(d, 1), 0xffffffd0ffffffc47ff5)) {
                    mstore(0, errorSelector)
                    mstore(4, shl(248, add(d, 43)))
                    revert(0, 0x24)
                }

                mstore(
                    resultPtr,
                    or(
                        or(shl(250, byte(0, mload(a))), shl(244, byte(0, mload(b)))),
                        or(shl(238, byte(0, mload(c))), shl(232, byte(0, mload(d))))
                    )
                )

                resultPtr := add(resultPtr, 3)
            }

            // Reset the value that was cached
            mstore(afterPtr, afterCache)

            // Store result length and update FMP to reserve allocated space
            mstore(result, resultLength)
            mstore(0x40, endPtr)
        }
    }
}

// src/ClassicalMachineWallet.sol

/// @title ClassicalMachineWallet — DELIBERATELY WEAK CONTROL. DO NOT USE.
/// @notice The "classical" way to give a machine a wallet: whoever holds the owner's classical (secp256k1)
///         key can move the funds. It exists only so the BRONT demo can show, side by side on testnet, that a
///         stolen classical key drains this wallet while BRONT's MachineWallet refuses the same key
///         (no ML-DSA-87 signature, no approved payee, no quorum). Not part of BRONT's security model.
contract ClassicalMachineWallet {
    IERC20 public immutable token;
    address public immutable owner;

    error NotOwner();
    error TokenTransferFailed();

    event Withdrawn(address indexed to, uint256 amount);

    constructor(IERC20 token_, address owner_) {
        token = token_;
        owner = owner_;
    }

    /// Trusts msg.sender only — the classical key IS the authority.
    function withdraw(address to, uint256 amount) external {
        if (msg.sender != owner) revert NotOwner();
        (bool ok, bytes memory ret) = address(token).call(abi.encodeCall(IERC20.transfer, (to, amount)));
        if (!ok || (ret.length != 0 && !abi.decode(ret, (bool)))) revert TokenTransferFailed();
        emit Withdrawn(to, amount);
    }
}

// lib/openzeppelin-contracts/utils/cryptography/MerkleProof.sol

// OpenZeppelin Contracts (last updated v5.6.0) (utils/cryptography/MerkleProof.sol)
// This file was procedurally generated from scripts/generate/templates/MerkleProof.js.

/**
 * @dev These functions deal with verification of Merkle Tree proofs.
 *
 * The tree and the proofs can be generated using our
 * https://github.com/OpenZeppelin/merkle-tree[JavaScript library].
 * You will find a quickstart guide in the readme.
 *
 * WARNING: You should avoid using leaf values that are 64 bytes long prior to
 * hashing, or use a hash function other than keccak256 for hashing leaves.
 * This is because the concatenation of a sorted pair of internal nodes in
 * the Merkle tree could be reinterpreted as a leaf value.
 * OpenZeppelin's JavaScript library generates Merkle trees that are safe
 * against this attack out of the box.
 *
 * IMPORTANT: Consider memory side-effects when using custom hashing functions
 * that access memory in an unsafe way.
 *
 * NOTE: This library supports proof verification for merkle trees built using
 * custom _commutative_ hashing functions (i.e. `H(a, b) == H(b, a)`). Proving
 * leaf inclusion in trees built using non-commutative hashing functions requires
 * additional logic that is not supported by this library.
 */
library MerkleProof {
    /**
     * @dev The multiproof provided is not valid.
     */
    error MerkleProofInvalidMultiproof();

    /**
     * @dev Returns true if a `leaf` can be proved to be a part of a Merkle tree
     * defined by `root`. For this, a `proof` must be provided, containing
     * sibling hashes on the branch from the leaf to the root of the tree. Each
     * pair of leaves and each pair of pre-images are assumed to be sorted.
     *
     * This version handles proofs in memory with the default hashing function.
     */
    function verify(bytes32[] memory proof, bytes32 root, bytes32 leaf) internal pure returns (bool) {
        return processProof(proof, leaf) == root;
    }

    /**
     * @dev Returns the rebuilt hash obtained by traversing a Merkle tree up
     * from `leaf` using `proof`. A `proof` is valid if and only if the rebuilt
     * hash matches the root of the tree. When processing the proof, the pairs
     * of leaves & pre-images are assumed to be sorted.
     *
     * This version handles proofs in memory with the default hashing function.
     */
    function processProof(bytes32[] memory proof, bytes32 leaf) internal pure returns (bytes32) {
        bytes32 computedHash = leaf;
        for (uint256 i = 0; i < proof.length; i++) {
            computedHash = Hashes.commutativeKeccak256(computedHash, proof[i]);
        }
        return computedHash;
    }

    /**
     * @dev Returns true if a `leaf` can be proved to be a part of a Merkle tree
     * defined by `root`. For this, a `proof` must be provided, containing
     * sibling hashes on the branch from the leaf to the root of the tree. Each
     * pair of leaves and each pair of pre-images are assumed to be sorted.
     *
     * This version handles proofs in memory with a custom hashing function.
     */
    function verify(
        bytes32[] memory proof,
        bytes32 root,
        bytes32 leaf,
        function(bytes32, bytes32) view returns (bytes32) hasher
    ) internal view returns (bool) {
        return processProof(proof, leaf, hasher) == root;
    }

    /**
     * @dev Returns the rebuilt hash obtained by traversing a Merkle tree up
     * from `leaf` using `proof`. A `proof` is valid if and only if the rebuilt
     * hash matches the root of the tree. When processing the proof, the pairs
     * of leaves & pre-images are assumed to be sorted.
     *
     * This version handles proofs in memory with a custom hashing function.
     */
    function processProof(
        bytes32[] memory proof,
        bytes32 leaf,
        function(bytes32, bytes32) view returns (bytes32) hasher
    ) internal view returns (bytes32) {
        bytes32 computedHash = leaf;
        for (uint256 i = 0; i < proof.length; i++) {
            computedHash = hasher(computedHash, proof[i]);
        }
        return computedHash;
    }

    /**
     * @dev Returns true if a `leaf` can be proved to be a part of a Merkle tree
     * defined by `root`. For this, a `proof` must be provided, containing
     * sibling hashes on the branch from the leaf to the root of the tree. Each
     * pair of leaves and each pair of pre-images are assumed to be sorted.
     *
     * This version handles proofs in calldata with the default hashing function.
     */
    function verifyCalldata(bytes32[] calldata proof, bytes32 root, bytes32 leaf) internal pure returns (bool) {
        return processProofCalldata(proof, leaf) == root;
    }

    /**
     * @dev Returns the rebuilt hash obtained by traversing a Merkle tree up
     * from `leaf` using `proof`. A `proof` is valid if and only if the rebuilt
     * hash matches the root of the tree. When processing the proof, the pairs
     * of leaves & pre-images are assumed to be sorted.
     *
     * This version handles proofs in calldata with the default hashing function.
     */
    function processProofCalldata(bytes32[] calldata proof, bytes32 leaf) internal pure returns (bytes32) {
        bytes32 computedHash = leaf;
        for (uint256 i = 0; i < proof.length; i++) {
            computedHash = Hashes.commutativeKeccak256(computedHash, proof[i]);
        }
        return computedHash;
    }

    /**
     * @dev Returns true if a `leaf` can be proved to be a part of a Merkle tree
     * defined by `root`. For this, a `proof` must be provided, containing
     * sibling hashes on the branch from the leaf to the root of the tree. Each
     * pair of leaves and each pair of pre-images are assumed to be sorted.
     *
     * This version handles proofs in calldata with a custom hashing function.
     */
    function verifyCalldata(
        bytes32[] calldata proof,
        bytes32 root,
        bytes32 leaf,
        function(bytes32, bytes32) view returns (bytes32) hasher
    ) internal view returns (bool) {
        return processProofCalldata(proof, leaf, hasher) == root;
    }

    /**
     * @dev Returns the rebuilt hash obtained by traversing a Merkle tree up
     * from `leaf` using `proof`. A `proof` is valid if and only if the rebuilt
     * hash matches the root of the tree. When processing the proof, the pairs
     * of leaves & pre-images are assumed to be sorted.
     *
     * This version handles proofs in calldata with a custom hashing function.
     */
    function processProofCalldata(
        bytes32[] calldata proof,
        bytes32 leaf,
        function(bytes32, bytes32) view returns (bytes32) hasher
    ) internal view returns (bytes32) {
        bytes32 computedHash = leaf;
        for (uint256 i = 0; i < proof.length; i++) {
            computedHash = hasher(computedHash, proof[i]);
        }
        return computedHash;
    }

    /**
     * @dev Returns true if the `leaves` can be simultaneously proven to be a part of a Merkle tree defined by
     * `root`, according to `proof` and `proofFlags` as described in {processMultiProof}.
     *
     * This version handles multiproofs in memory with the default hashing function.
     *
     * CAUTION: Not all Merkle trees admit multiproofs. See {processMultiProof} for details.
     *
     * NOTE: Consider the case where `root == proof[0] && leaves.length == 0` as it will return `true`.
     * The `leaves` must be validated independently. See {processMultiProof}.
     */
    function multiProofVerify(
        bytes32[] memory proof,
        bool[] memory proofFlags,
        bytes32 root,
        bytes32[] memory leaves
    ) internal pure returns (bool) {
        return processMultiProof(proof, proofFlags, leaves) == root;
    }

    /**
     * @dev Returns the root of a tree reconstructed from `leaves` and sibling nodes in `proof`. The reconstruction
     * proceeds by incrementally reconstructing all inner nodes by combining a leaf/inner node with either another
     * leaf/inner node or a proof sibling node, depending on whether each `proofFlags` item is true or false
     * respectively.
     *
     * This version handles multiproofs in memory with the default hashing function.
     *
     * CAUTION: Not all Merkle trees admit multiproofs. To use multiproofs, it is sufficient to ensure that: 1) the tree
     * is complete (but not necessarily perfect), 2) the leaves to be proven are in the opposite order they are in the
     * tree (i.e., as seen from right to left starting at the deepest layer and continuing at the next layer).
     *
     * NOTE: The _empty set_ (i.e. the case where `proof.length == 1 && leaves.length == 0`) is considered a no-op,
     * and therefore a valid multiproof (i.e. it returns `proof[0]`). Consider disallowing this case if you're not
     * validating the leaves elsewhere.
     */
    function processMultiProof(
        bytes32[] memory proof,
        bool[] memory proofFlags,
        bytes32[] memory leaves
    ) internal pure returns (bytes32 merkleRoot) {
        // This function rebuilds the root hash by traversing the tree up from the leaves. The root is rebuilt by
        // consuming and producing values on a queue. The queue starts with the `leaves` array, then goes onto the
        // `hashes` array. At the end of the process, the last hash in the `hashes` array should contain the root of
        // the Merkle tree.
        uint256 leavesLen = leaves.length;
        uint256 proofFlagsLen = proofFlags.length;

        // Check proof validity.
        if (leavesLen + proof.length != proofFlagsLen + 1) {
            revert MerkleProofInvalidMultiproof();
        }

        if (proofFlagsLen > 0) {
            // The xxxPos values are "pointers" to the next value to consume in each array. All accesses are done using
            // `xxx[xxxPos++]`, which return the current value and increment the pointer, thus mimicking a queue's "pop".
            bytes32[] memory hashes = new bytes32[](proofFlagsLen);
            uint256 leafPos = 0;
            uint256 hashPos = 0;
            uint256 proofPos = 0;
            // At each step, we compute the next hash using two values:
            // - a value from the "main queue". If not all leaves have been consumed, we get the next leaf, otherwise we
            //   get the next hash.
            // - depending on the flag, either another value from the "main queue" (merging branches) or an element from the
            //   `proof` array.
            for (uint256 i = 0; i < proofFlagsLen; i++) {
                bytes32 a = leafPos < leavesLen ? leaves[leafPos++] : hashes[hashPos++];
                bytes32 b = proofFlags[i]
                    ? (leafPos < leavesLen ? leaves[leafPos++] : hashes[hashPos++])
                    : proof[proofPos++];
                hashes[i] = Hashes.commutativeKeccak256(a, b);
            }
            if (proofPos != proof.length) {
                revert MerkleProofInvalidMultiproof();
            }
            unchecked {
                return hashes[proofFlagsLen - 1];
            }
        } else if (leavesLen > 0) {
            return leaves[0];
        } else {
            return proof[0];
        }
    }

    /**
     * @dev Returns true if the `leaves` can be simultaneously proven to be a part of a Merkle tree defined by
     * `root`, according to `proof` and `proofFlags` as described in {processMultiProof}.
     *
     * This version handles multiproofs in memory with a custom hashing function.
     *
     * CAUTION: Not all Merkle trees admit multiproofs. See {processMultiProof} for details.
     *
     * NOTE: Consider the case where `root == proof[0] && leaves.length == 0` as it will return `true`.
     * The `leaves` must be validated independently. See {processMultiProof}.
     */
    function multiProofVerify(
        bytes32[] memory proof,
        bool[] memory proofFlags,
        bytes32 root,
        bytes32[] memory leaves,
        function(bytes32, bytes32) view returns (bytes32) hasher
    ) internal view returns (bool) {
        return processMultiProof(proof, proofFlags, leaves, hasher) == root;
    }

    /**
     * @dev Returns the root of a tree reconstructed from `leaves` and sibling nodes in `proof`. The reconstruction
     * proceeds by incrementally reconstructing all inner nodes by combining a leaf/inner node with either another
     * leaf/inner node or a proof sibling node, depending on whether each `proofFlags` item is true or false
     * respectively.
     *
     * This version handles multiproofs in memory with a custom hashing function.
     *
     * CAUTION: Not all Merkle trees admit multiproofs. To use multiproofs, it is sufficient to ensure that: 1) the tree
     * is complete (but not necessarily perfect), 2) the leaves to be proven are in the opposite order they are in the
     * tree (i.e., as seen from right to left starting at the deepest layer and continuing at the next layer).
     *
     * NOTE: The _empty set_ (i.e. the case where `proof.length == 1 && leaves.length == 0`) is considered a no-op,
     * and therefore a valid multiproof (i.e. it returns `proof[0]`). Consider disallowing this case if you're not
     * validating the leaves elsewhere.
     */
    function processMultiProof(
        bytes32[] memory proof,
        bool[] memory proofFlags,
        bytes32[] memory leaves,
        function(bytes32, bytes32) view returns (bytes32) hasher
    ) internal view returns (bytes32 merkleRoot) {
        // This function rebuilds the root hash by traversing the tree up from the leaves. The root is rebuilt by
        // consuming and producing values on a queue. The queue starts with the `leaves` array, then goes onto the
        // `hashes` array. At the end of the process, the last hash in the `hashes` array should contain the root of
        // the Merkle tree.
        uint256 leavesLen = leaves.length;
        uint256 proofFlagsLen = proofFlags.length;

        // Check proof validity.
        if (leavesLen + proof.length != proofFlagsLen + 1) {
            revert MerkleProofInvalidMultiproof();
        }

        if (proofFlagsLen > 0) {
            // The xxxPos values are "pointers" to the next value to consume in each array. All accesses are done using
            // `xxx[xxxPos++]`, which return the current value and increment the pointer, thus mimicking a queue's "pop".
            bytes32[] memory hashes = new bytes32[](proofFlagsLen);
            uint256 leafPos = 0;
            uint256 hashPos = 0;
            uint256 proofPos = 0;
            // At each step, we compute the next hash using two values:
            // - a value from the "main queue". If not all leaves have been consumed, we get the next leaf, otherwise we
            //   get the next hash.
            // - depending on the flag, either another value from the "main queue" (merging branches) or an element from the
            //   `proof` array.
            for (uint256 i = 0; i < proofFlagsLen; i++) {
                bytes32 a = leafPos < leavesLen ? leaves[leafPos++] : hashes[hashPos++];
                bytes32 b = proofFlags[i]
                    ? (leafPos < leavesLen ? leaves[leafPos++] : hashes[hashPos++])
                    : proof[proofPos++];
                hashes[i] = hasher(a, b);
            }
            if (proofPos != proof.length) {
                revert MerkleProofInvalidMultiproof();
            }
            unchecked {
                return hashes[proofFlagsLen - 1];
            }
        } else if (leavesLen > 0) {
            return leaves[0];
        } else {
            return proof[0];
        }
    }

    /**
     * @dev Returns true if the `leaves` can be simultaneously proven to be a part of a Merkle tree defined by
     * `root`, according to `proof` and `proofFlags` as described in {processMultiProof}.
     *
     * This version handles multiproofs in calldata with the default hashing function.
     *
     * CAUTION: Not all Merkle trees admit multiproofs. See {processMultiProof} for details.
     *
     * NOTE: Consider the case where `root == proof[0] && leaves.length == 0` as it will return `true`.
     * The `leaves` must be validated independently. See {processMultiProofCalldata}.
     */
    function multiProofVerifyCalldata(
        bytes32[] calldata proof,
        bool[] calldata proofFlags,
        bytes32 root,
        bytes32[] memory leaves
    ) internal pure returns (bool) {
        return processMultiProofCalldata(proof, proofFlags, leaves) == root;
    }

    /**
     * @dev Returns the root of a tree reconstructed from `leaves` and sibling nodes in `proof`. The reconstruction
     * proceeds by incrementally reconstructing all inner nodes by combining a leaf/inner node with either another
     * leaf/inner node or a proof sibling node, depending on whether each `proofFlags` item is true or false
     * respectively.
     *
     * This version handles multiproofs in calldata with the default hashing function.
     *
     * CAUTION: Not all Merkle trees admit multiproofs. To use multiproofs, it is sufficient to ensure that: 1) the tree
     * is complete (but not necessarily perfect), 2) the leaves to be proven are in the opposite order they are in the
     * tree (i.e., as seen from right to left starting at the deepest layer and continuing at the next layer).
     *
     * NOTE: The _empty set_ (i.e. the case where `proof.length == 1 && leaves.length == 0`) is considered a no-op,
     * and therefore a valid multiproof (i.e. it returns `proof[0]`). Consider disallowing this case if you're not
     * validating the leaves elsewhere.
     */
    function processMultiProofCalldata(
        bytes32[] calldata proof,
        bool[] calldata proofFlags,
        bytes32[] memory leaves
    ) internal pure returns (bytes32 merkleRoot) {
        // This function rebuilds the root hash by traversing the tree up from the leaves. The root is rebuilt by
        // consuming and producing values on a queue. The queue starts with the `leaves` array, then goes onto the
        // `hashes` array. At the end of the process, the last hash in the `hashes` array should contain the root of
        // the Merkle tree.
        uint256 leavesLen = leaves.length;
        uint256 proofFlagsLen = proofFlags.length;

        // Check proof validity.
        if (leavesLen + proof.length != proofFlagsLen + 1) {
            revert MerkleProofInvalidMultiproof();
        }

        if (proofFlagsLen > 0) {
            // The xxxPos values are "pointers" to the next value to consume in each array. All accesses are done using
            // `xxx[xxxPos++]`, which return the current value and increment the pointer, thus mimicking a queue's "pop".
            bytes32[] memory hashes = new bytes32[](proofFlagsLen);
            uint256 leafPos = 0;
            uint256 hashPos = 0;
            uint256 proofPos = 0;
            // At each step, we compute the next hash using two values:
            // - a value from the "main queue". If not all leaves have been consumed, we get the next leaf, otherwise we
            //   get the next hash.
            // - depending on the flag, either another value from the "main queue" (merging branches) or an element from the
            //   `proof` array.
            for (uint256 i = 0; i < proofFlagsLen; i++) {
                bytes32 a = leafPos < leavesLen ? leaves[leafPos++] : hashes[hashPos++];
                bytes32 b = proofFlags[i]
                    ? (leafPos < leavesLen ? leaves[leafPos++] : hashes[hashPos++])
                    : proof[proofPos++];
                hashes[i] = Hashes.commutativeKeccak256(a, b);
            }
            if (proofPos != proof.length) {
                revert MerkleProofInvalidMultiproof();
            }
            unchecked {
                return hashes[proofFlagsLen - 1];
            }
        } else if (leavesLen > 0) {
            return leaves[0];
        } else {
            return proof[0];
        }
    }

    /**
     * @dev Returns true if the `leaves` can be simultaneously proven to be a part of a Merkle tree defined by
     * `root`, according to `proof` and `proofFlags` as described in {processMultiProof}.
     *
     * This version handles multiproofs in calldata with a custom hashing function.
     *
     * CAUTION: Not all Merkle trees admit multiproofs. See {processMultiProof} for details.
     *
     * NOTE: Consider the case where `root == proof[0] && leaves.length == 0` as it will return `true`.
     * The `leaves` must be validated independently. See {processMultiProofCalldata}.
     */
    function multiProofVerifyCalldata(
        bytes32[] calldata proof,
        bool[] calldata proofFlags,
        bytes32 root,
        bytes32[] memory leaves,
        function(bytes32, bytes32) view returns (bytes32) hasher
    ) internal view returns (bool) {
        return processMultiProofCalldata(proof, proofFlags, leaves, hasher) == root;
    }

    /**
     * @dev Returns the root of a tree reconstructed from `leaves` and sibling nodes in `proof`. The reconstruction
     * proceeds by incrementally reconstructing all inner nodes by combining a leaf/inner node with either another
     * leaf/inner node or a proof sibling node, depending on whether each `proofFlags` item is true or false
     * respectively.
     *
     * This version handles multiproofs in calldata with a custom hashing function.
     *
     * CAUTION: Not all Merkle trees admit multiproofs. To use multiproofs, it is sufficient to ensure that: 1) the tree
     * is complete (but not necessarily perfect), 2) the leaves to be proven are in the opposite order they are in the
     * tree (i.e., as seen from right to left starting at the deepest layer and continuing at the next layer).
     *
     * NOTE: The _empty set_ (i.e. the case where `proof.length == 1 && leaves.length == 0`) is considered a no-op,
     * and therefore a valid multiproof (i.e. it returns `proof[0]`). Consider disallowing this case if you're not
     * validating the leaves elsewhere.
     */
    function processMultiProofCalldata(
        bytes32[] calldata proof,
        bool[] calldata proofFlags,
        bytes32[] memory leaves,
        function(bytes32, bytes32) view returns (bytes32) hasher
    ) internal view returns (bytes32 merkleRoot) {
        // This function rebuilds the root hash by traversing the tree up from the leaves. The root is rebuilt by
        // consuming and producing values on a queue. The queue starts with the `leaves` array, then goes onto the
        // `hashes` array. At the end of the process, the last hash in the `hashes` array should contain the root of
        // the Merkle tree.
        uint256 leavesLen = leaves.length;
        uint256 proofFlagsLen = proofFlags.length;

        // Check proof validity.
        if (leavesLen + proof.length != proofFlagsLen + 1) {
            revert MerkleProofInvalidMultiproof();
        }

        if (proofFlagsLen > 0) {
            // The xxxPos values are "pointers" to the next value to consume in each array. All accesses are done using
            // `xxx[xxxPos++]`, which return the current value and increment the pointer, thus mimicking a queue's "pop".
            bytes32[] memory hashes = new bytes32[](proofFlagsLen);
            uint256 leafPos = 0;
            uint256 hashPos = 0;
            uint256 proofPos = 0;
            // At each step, we compute the next hash using two values:
            // - a value from the "main queue". If not all leaves have been consumed, we get the next leaf, otherwise we
            //   get the next hash.
            // - depending on the flag, either another value from the "main queue" (merging branches) or an element from the
            //   `proof` array.
            for (uint256 i = 0; i < proofFlagsLen; i++) {
                bytes32 a = leafPos < leavesLen ? leaves[leafPos++] : hashes[hashPos++];
                bytes32 b = proofFlags[i]
                    ? (leafPos < leavesLen ? leaves[leafPos++] : hashes[hashPos++])
                    : proof[proofPos++];
                hashes[i] = hasher(a, b);
            }
            if (proofPos != proof.length) {
                revert MerkleProofInvalidMultiproof();
            }
            unchecked {
                return hashes[proofFlagsLen - 1];
            }
        } else if (leavesLen > 0) {
            return leaves[0];
        } else {
            return proof[0];
        }
    }
}

// src/ReleaseRegistry.sol

/// @title ReleaseRegistry — firmware releases approved by 2-of-3 ML-DSA-87 roles
/// @notice A release (device class, version, manifest hash) is approved only after two DISTINCT roles
///         (maker, auditor, operator) sign it with ML-DSA-87. Versions per device class only go up.
///         A revocation also needs 2-of-3; once revoked, a release is never approved again.
///         v3 (change order 9.1): a RECALL also needs 2-of-3 (same reason + severity). Severity 2 stops payments
///         for every machine on that release and raises the class's recall floor: machines recover only by
///         attesting a strictly newer approved release. A recalled release can never be approved again.
contract ReleaseRegistry is PQAuth {
    uint8 public constant MAKER = 0;
    uint8 public constant AUDITOR = 1;
    uint8 public constant OPERATOR = 2;

    bytes32 public constant REGISTER_ROLE_KEY_TYPEHASH = keccak256("RegisterRoleKey(uint8 role,bytes32 keyHash)");
    bytes32 public constant APPROVE_RELEASE_TYPEHASH = keccak256(
        "ApproveRelease(uint256 releaseId,bytes32 deviceClass,uint32 version,bytes32 manifestHash,uint8 role,uint256 nonce,uint256 deadline)"
    );
    bytes32 public constant REVOKE_RELEASE_TYPEHASH =
        keccak256("RevokeRelease(uint256 releaseId,uint8 role,uint256 nonce,uint256 deadline)");
    bytes32 public constant RECALL_RELEASE_TYPEHASH = keccak256(
        "RecallRelease(uint256 releaseId,bytes32 reasonHash,uint8 severity,uint8 role,uint256 nonce,uint256 deadline)"
    );
    uint8 public constant SEVERITY_ADVISORY = 1;
    uint8 public constant SEVERITY_STOP_PAYMENTS = 2;

    struct Release {
        bytes32 deviceClass;
        uint32 version;
        bytes32 manifestHash;
        uint8 approvalMask; // bit i = role i approved
        uint8 revokeMask; // bit i = role i signed the revocation
        bool approved;
        bool revoked;
        uint8 recallMask; // bit i = role i signed the recall
        bool recalled;
        uint8 recallSeverity;
        bytes32 recallReason;
        uint64 recalledAt;
    }

    address public immutable admin;
    bool public rolesLocked;
    bytes32[3] public roleKeyHash;

    uint256 public releaseCount;
    mapping(uint256 => Release) internal _releases;
    mapping(bytes32 => uint32) public lastApprovedVersion;
    /// deviceClass => version => releaseId + 1 (0 = none approved)
    mapping(bytes32 => mapping(uint32 => uint256)) internal _approvedId;
    /// deviceClass => highest version recalled with severity 2 (attestations must be strictly above it)
    mapping(bytes32 => uint32) public recallFloor;

    error NotAdmin();
    error RolesLocked();
    error RolesNotLocked();
    error InvalidRole();
    error RoleKeyAlreadySet();
    error DuplicateRoleKey();
    error UnknownRelease();
    error InvalidVersion();
    error VersionRollback(uint32 lastApproved, uint32 proposed);
    error RoleAlreadySigned(uint8 role);
    error ReleaseIsRevoked();
    error AlreadyApproved();
    error NoQuorum(uint8 approvals);
    error RecalledForever();
    error RecallMismatch();
    error InvalidSeverity();
    error NotApproved();

    event RoleKeyRegistered(uint8 indexed role, bytes32 keyHash);
    event RolesLockedEvent();
    event ReleaseProposed(uint256 indexed releaseId, bytes32 indexed deviceClass, uint32 version, bytes32 manifestHash);
    event ReleaseApprovalAdded(uint256 indexed releaseId, uint8 indexed role);
    event ReleaseApproved(uint256 indexed releaseId, bytes32 indexed deviceClass, uint32 version);
    event ReleaseRevocationAdded(uint256 indexed releaseId, uint8 indexed role);
    event ReleaseRevoked(uint256 indexed releaseId);
    event ReleaseRecallVote(uint256 indexed releaseId, uint8 indexed role, bytes32 reasonHash, uint8 severity);
    event ReleaseRecalled(uint256 indexed releaseId, bytes32 reasonHash, uint8 severity);

    constructor() {
        admin = msg.sender;
    }

    // ----- one-time role setup (proof of possession required) -----

    function registerRoleKey(uint8 role, bytes calldata pubkey, bytes calldata popSig) external {
        if (msg.sender != admin) revert NotAdmin();
        if (rolesLocked) revert RolesLocked();
        if (role > OPERATOR) revert InvalidRole();
        if (roleKeyHash[role] != bytes32(0)) revert RoleKeyAlreadySet();
        bytes32 keyHash = keccak256(pubkey);
        for (uint8 r = 0; r <= OPERATOR; r++) {
            if (roleKeyHash[r] == keyHash) revert DuplicateRoleKey();
        }
        _verifyPQ(pubkey, keyHash, abi.encode(DOMAIN, block.chainid, address(this), REGISTER_ROLE_KEY_TYPEHASH, role, keyHash), popSig);
        roleKeyHash[role] = keyHash;
        emit RoleKeyRegistered(role, keyHash);
    }

    function lockRoles() external {
        if (msg.sender != admin) revert NotAdmin();
        if (rolesLocked) revert RolesLocked();
        for (uint8 r = 0; r <= OPERATOR; r++) {
            if (roleKeyHash[r] == bytes32(0)) revert InvalidRole();
        }
        rolesLocked = true;
        emit RolesLockedEvent();
    }

    // ----- releases -----

    function proposeRelease(bytes32 deviceClass, uint32 version, bytes32 manifestHash) external returns (uint256 releaseId) {
        if (version == 0) revert InvalidVersion();
        uint32 last = lastApprovedVersion[deviceClass];
        if (version <= last) revert VersionRollback(last, version);
        releaseId = releaseCount++;
        _releases[releaseId] = Release(deviceClass, version, manifestHash, 0, 0, false, false, 0, false, 0, bytes32(0), 0);
        emit ReleaseProposed(releaseId, deviceClass, version, manifestHash);
    }

    function approveRelease(
        uint256 releaseId,
        uint8 role,
        bytes calldata pubkey,
        uint256 nonce,
        uint256 deadline,
        bytes calldata sig
    ) external {
        if (!rolesLocked) revert RolesNotLocked();
        if (releaseId >= releaseCount) revert UnknownRelease();
        if (role > OPERATOR) revert InvalidRole();
        Release storage r = _releases[releaseId];
        if (r.revoked) revert ReleaseIsRevoked();
        if (r.recalled) revert RecalledForever();
        uint8 bit = uint8(1 << role);
        if (r.approvalMask & bit != 0) revert RoleAlreadySigned(role);
        _checkDeadline(deadline);
        bytes32 keyHash = roleKeyHash[role];
        _useNonce(keyHash, nonce);
        _verifyPQ(
            pubkey,
            keyHash,
            abi.encode(
                DOMAIN, block.chainid, address(this), APPROVE_RELEASE_TYPEHASH,
                releaseId, r.deviceClass, r.version, r.manifestHash, role, nonce, deadline
            ),
            sig
        );
        r.approvalMask |= bit;
        emit ReleaseApprovalAdded(releaseId, role);
    }

    /// @notice Makes a release installable. Needs 2 distinct ML-DSA role approvals; anyone may call.
    function activateRelease(uint256 releaseId) external {
        if (releaseId >= releaseCount) revert UnknownRelease();
        Release storage r = _releases[releaseId];
        if (r.revoked) revert ReleaseIsRevoked();
        if (r.recalled) revert RecalledForever();
        if (r.approved) revert AlreadyApproved();
        uint8 n = _popcount(r.approvalMask);
        if (n < 2) revert NoQuorum(n);
        uint32 last = lastApprovedVersion[r.deviceClass];
        if (r.version <= last) revert VersionRollback(last, r.version);
        r.approved = true;
        lastApprovedVersion[r.deviceClass] = r.version;
        _approvedId[r.deviceClass][r.version] = releaseId + 1;
        emit ReleaseApproved(releaseId, r.deviceClass, r.version);
    }

    function revokeRelease(
        uint256 releaseId,
        uint8 role,
        bytes calldata pubkey,
        uint256 nonce,
        uint256 deadline,
        bytes calldata sig
    ) external {
        if (!rolesLocked) revert RolesNotLocked();
        if (releaseId >= releaseCount) revert UnknownRelease();
        if (role > OPERATOR) revert InvalidRole();
        Release storage r = _releases[releaseId];
        if (r.revoked) revert ReleaseIsRevoked();
        uint8 bit = uint8(1 << role);
        if (r.revokeMask & bit != 0) revert RoleAlreadySigned(role);
        _checkDeadline(deadline);
        bytes32 keyHash = roleKeyHash[role];
        _useNonce(keyHash, nonce);
        _verifyPQ(
            pubkey,
            keyHash,
            abi.encode(DOMAIN, block.chainid, address(this), REVOKE_RELEASE_TYPEHASH, releaseId, role, nonce, deadline),
            sig
        );
        r.revokeMask |= bit;
        emit ReleaseRevocationAdded(releaseId, role);
        if (_popcount(r.revokeMask) >= 2) {
            r.revoked = true;
            emit ReleaseRevoked(releaseId);
        }
    }

    // ----- recall (change order 9.1) -----

    /// @notice Recall an APPROVED release. Needs 2 distinct roles signing the SAME reason and severity.
    ///         Severity 2 (stop payments) blocks every machine on this release at pay time and raises the
    ///         class's recall floor. A recalled release can never be approved again.
    function recallRelease(
        uint256 releaseId,
        bytes32 reasonHash,
        uint8 severity,
        uint8 role,
        bytes calldata pubkey,
        uint256 nonce,
        uint256 deadline,
        bytes calldata sig
    ) external {
        if (!rolesLocked) revert RolesNotLocked();
        if (releaseId >= releaseCount) revert UnknownRelease();
        if (role > OPERATOR) revert InvalidRole();
        if (severity != SEVERITY_ADVISORY && severity != SEVERITY_STOP_PAYMENTS) revert InvalidSeverity();
        Release storage r = _releases[releaseId];
        if (!r.approved) revert NotApproved();
        if (r.recalled) revert RecalledForever();
        uint8 bit = uint8(1 << role);
        if (r.recallMask & bit != 0) revert RoleAlreadySigned(role);
        if (r.recallMask != 0 && (r.recallReason != reasonHash || r.recallSeverity != severity)) revert RecallMismatch();
        _checkDeadline(deadline);
        bytes32 keyHash = roleKeyHash[role];
        _useNonce(keyHash, nonce);
        _verifyPQ(
            pubkey,
            keyHash,
            abi.encode(DOMAIN, block.chainid, address(this), RECALL_RELEASE_TYPEHASH, releaseId, reasonHash, severity, role, nonce, deadline),
            sig
        );
        r.recallMask |= bit;
        r.recallReason = reasonHash;
        r.recallSeverity = severity;
        emit ReleaseRecallVote(releaseId, role, reasonHash, severity);
        if (_popcount(r.recallMask) >= 2) {
            r.recalled = true;
            r.recalledAt = uint64(block.timestamp);
            if (severity == SEVERITY_STOP_PAYMENTS && r.version > recallFloor[r.deviceClass]) recallFloor[r.deviceClass] = r.version;
            emit ReleaseRecalled(releaseId, reasonHash, severity);
        }
    }

    /// @notice releaseId of the approved release (deviceClass, version), if any.
    function approvedReleaseId(bytes32 deviceClass, uint32 version) external view returns (bool found, uint256 releaseId) {
        uint256 idPlus1 = _approvedId[deviceClass][version];
        if (idPlus1 == 0) return (false, 0);
        return (true, idPlus1 - 1);
    }

    /// @notice true when the release is recalled with severity 2 (stop payments).
    function isBlockedByRecall(uint256 releaseId) public view returns (bool) {
        if (releaseId >= releaseCount) return false;
        Release storage r = _releases[releaseId];
        return r.recalled && r.recallSeverity == SEVERITY_STOP_PAYMENTS;
    }

    // ----- views -----

    function isApproved(bytes32 deviceClass, uint32 version) public view returns (bool) {
        uint256 idPlus1 = _approvedId[deviceClass][version];
        if (idPlus1 == 0) return false;
        Release storage r = _releases[idPlus1 - 1];
        return r.approved && !r.revoked;
    }

    /// @notice Manifest hash of the approved, non-revoked release (deviceClass, version), or 0.
    ///         Machines attest to exactly this hash (hash of the software they actually run).
    function approvedManifest(bytes32 deviceClass, uint32 version) external view returns (bytes32) {
        uint256 idPlus1 = _approvedId[deviceClass][version];
        if (idPlus1 == 0) return bytes32(0);
        Release storage r = _releases[idPlus1 - 1];
        return (r.approved && !r.revoked) ? r.manifestHash : bytes32(0);
    }

    function getRelease(uint256 releaseId) external view returns (Release memory) {
        if (releaseId >= releaseCount) revert UnknownRelease();
        return _releases[releaseId];
    }

    function _popcount(uint8 m) internal pure returns (uint8 c) {
        while (m != 0) {
            c += m & 1;
            m >>= 1;
        }
    }
}

// lib/openzeppelin-contracts/utils/math/SignedMath.sol

// OpenZeppelin Contracts (last updated v5.1.0) (utils/math/SignedMath.sol)

/**
 * @dev Standard signed math utilities missing in the Solidity language.
 */
library SignedMath {
    /**
     * @dev Branchless ternary evaluation for `a ? b : c`. Gas costs are constant.
     *
     * IMPORTANT: This function may reduce bytecode size and consume less gas when used standalone.
     * However, the compiler may optimize Solidity ternary operations (i.e. `a ? b : c`) to only compute
     * one branch when needed, making this function more expensive.
     */
    function ternary(bool condition, int256 a, int256 b) internal pure returns (int256) {
        unchecked {
            // branchless ternary works because:
            // b ^ (a ^ b) == a
            // b ^ 0 == b
            return b ^ ((a ^ b) * int256(SafeCast.toUint(condition)));
        }
    }

    /**
     * @dev Returns the largest of two signed numbers.
     */
    function max(int256 a, int256 b) internal pure returns (int256) {
        return ternary(a > b, a, b);
    }

    /**
     * @dev Returns the smallest of two signed numbers.
     */
    function min(int256 a, int256 b) internal pure returns (int256) {
        return ternary(a < b, a, b);
    }

    /**
     * @dev Returns the average of two signed numbers without overflow.
     * The result is rounded towards zero.
     */
    function average(int256 a, int256 b) internal pure returns (int256) {
        // Formula from the book "Hacker's Delight"
        int256 x = (a & b) + ((a ^ b) >> 1);
        return x + (int256(uint256(x) >> 255) & (a ^ b));
    }

    /**
     * @dev Returns the absolute unsigned value of a signed value.
     */
    function abs(int256 n) internal pure returns (uint256) {
        unchecked {
            // Formula from the "Bit Twiddling Hacks" by Sean Eron Anderson.
            // Since `n` is a signed integer, the generated bytecode will use the SAR opcode to perform the right shift,
            // taking advantage of the most significant (or "sign" bit) in two's complement representation.
            // This opcode adds new most significant bits set to the value of the previous most significant bit. As a result,
            // the mask will either be `bytes32(0)` (if n is positive) or `~bytes32(0)` (if n is negative).
            int256 mask = n >> 255;

            // A `bytes32(0)` mask leaves the input unchanged, while a `~bytes32(0)` mask complements it.
            return uint256((n + mask) ^ mask);
        }
    }
}

// src/FleetRegistry.sol

/// @title FleetRegistry — machines registered by a maker ML-DSA-87 credential, revocable by the operator
/// @notice v3 (change orders 9.2 / 9.3): each machine is a Consumer or a Provider (with a service category,
///         e.g. COMPUTE); the maker signs kind + category into the credential. A machine can bind an
///         ML-KEM-1024 public key (for sealed fixes) with its own ML-DSA-87 signature.
/// @dev registerMachine takes the full machine public key (not only its hash) because the machine's proof of
///      possession cannot be verified without it. Only the hash is stored.
contract FleetRegistry is PQAuth {
    uint8 public constant KIND_CONSUMER = 0;
    uint8 public constant KIND_PROVIDER = 1;
    uint256 public constant KEM_PUBKEY_LENGTH = 1568; // ML-KEM-1024 encapsulation key (FIPS 203)

    bytes32 public constant REGISTER_MACHINE_TYPEHASH = keccak256(
        "RegisterMachine(bytes32 machineId,bytes32 deviceClass,bytes32 machineKeyHash,uint8 kind,bytes32 serviceCategory,uint256 nonce,uint256 deadline)"
    );
    bytes32 public constant MACHINE_POP_TYPEHASH = keccak256("MachinePoP(bytes32 machineId,bytes32 machineKeyHash)");
    bytes32 public constant REVOKE_MACHINE_TYPEHASH =
        keccak256("RevokeMachine(bytes32 machineId,uint256 nonce,uint256 deadline)");
    bytes32 public constant BIND_KEM_KEY_TYPEHASH =
        keccak256("BindKemKey(bytes32 machineId,bytes32 kemKeyHash,uint256 nonce,uint256 deadline)");

    struct Machine {
        bytes32 deviceClass;
        bytes32 machineKeyHash;
        bytes32 makerKeyHash; // maker credential the machine was registered under
        bool registered;
        bool revoked;
        uint8 kind; // KIND_CONSUMER | KIND_PROVIDER
        bytes32 serviceCategory; // providers only, e.g. keccak256("COMPUTE")
        bytes32 kemKeyHash; // keccak256 of the bound ML-KEM-1024 public key (0 = none)
    }

    ReleaseRegistry public immutable releases;
    mapping(bytes32 => Machine) internal _machines;
    uint256 public machineCount;

    error InvalidMachineId();
    error AlreadyRegistered();
    error UnknownMachine();
    error MachineRevoked();
    error RolesNotLocked();
    error InvalidKind();
    error InvalidKemKey();

    event MachineRegistered(bytes32 indexed machineId, bytes32 indexed deviceClass, bytes32 machineKeyHash, uint8 kind, bytes32 serviceCategory);
    event MachineRevokedEvent(bytes32 indexed machineId);
    /// full key emitted so fix publishers can read the recipient list from chain
    event KemKeyBound(bytes32 indexed machineId, bytes32 kemKeyHash, bytes kemPubkey);

    constructor(ReleaseRegistry releases_) {
        releases = releases_;
    }

    function registerMachine(
        bytes32 machineId,
        bytes32 deviceClass,
        uint8 kind,
        bytes32 serviceCategory,
        bytes calldata machinePubkey,
        bytes calldata makerPubkey,
        bytes calldata makerSig,
        bytes calldata popSig,
        uint256 nonce,
        uint256 deadline
    ) external {
        if (!releases.rolesLocked()) revert RolesNotLocked();
        if (machineId == bytes32(0)) revert InvalidMachineId();
        if (kind > KIND_PROVIDER || (kind == KIND_PROVIDER && serviceCategory == bytes32(0))) revert InvalidKind();
        if (_machines[machineId].registered) revert AlreadyRegistered();
        _checkDeadline(deadline);
        bytes32 makerHash = releases.roleKeyHash(releases.MAKER());
        _useNonce(makerHash, nonce);
        bytes32 machineKeyHash = keccak256(machinePubkey);
        // 1) maker credential over (machineId, deviceClass, machine key, kind, category)
        _verifyPQ(
            makerPubkey,
            makerHash,
            abi.encode(
                DOMAIN, block.chainid, address(this), REGISTER_MACHINE_TYPEHASH,
                machineId, deviceClass, machineKeyHash, kind, serviceCategory, nonce, deadline
            ),
            makerSig
        );
        // 2) machine proof of possession
        _verifyPQ(
            machinePubkey,
            machineKeyHash,
            abi.encode(DOMAIN, block.chainid, address(this), MACHINE_POP_TYPEHASH, machineId, machineKeyHash),
            popSig
        );
        _machines[machineId] = Machine(deviceClass, machineKeyHash, makerHash, true, false, kind, serviceCategory, bytes32(0));
        machineCount++;
        emit MachineRegistered(machineId, deviceClass, machineKeyHash, kind, serviceCategory);
    }

    function revokeMachine(
        bytes32 machineId,
        bytes calldata operatorPubkey,
        uint256 nonce,
        uint256 deadline,
        bytes calldata sig
    ) external {
        Machine storage m = _machines[machineId];
        if (!m.registered) revert UnknownMachine();
        if (m.revoked) revert MachineRevoked();
        _checkDeadline(deadline);
        bytes32 opHash = releases.roleKeyHash(releases.OPERATOR());
        _useNonce(opHash, nonce);
        _verifyPQ(
            operatorPubkey,
            opHash,
            abi.encode(DOMAIN, block.chainid, address(this), REVOKE_MACHINE_TYPEHASH, machineId, nonce, deadline),
            sig
        );
        m.revoked = true;
        emit MachineRevokedEvent(machineId);
    }

    /// @notice Bind the machine's ML-KEM-1024 public key to its ML-DSA-87 identity (signed by the machine).
    function bindKemKey(
        bytes32 machineId,
        bytes calldata kemPubkey,
        bytes calldata machinePubkey,
        uint256 nonce,
        uint256 deadline,
        bytes calldata sig
    ) external {
        Machine storage m = _machines[machineId];
        if (!m.registered) revert UnknownMachine();
        if (m.revoked) revert MachineRevoked();
        if (kemPubkey.length != KEM_PUBKEY_LENGTH) revert InvalidKemKey();
        _checkDeadline(deadline);
        _useNonce(m.machineKeyHash, nonce);
        bytes32 kemHash = keccak256(kemPubkey);
        _verifyPQ(
            machinePubkey,
            m.machineKeyHash,
            abi.encode(DOMAIN, block.chainid, address(this), BIND_KEM_KEY_TYPEHASH, machineId, kemHash, nonce, deadline),
            sig
        );
        m.kemKeyHash = kemHash;
        emit KemKeyBound(machineId, kemHash, kemPubkey);
    }

    function getMachine(bytes32 machineId) external view returns (Machine memory) {
        return _machines[machineId];
    }

    function isRevoked(bytes32 machineId) external view returns (bool) {
        return _machines[machineId].revoked;
    }

    /// @notice Registered under the CURRENT maker key. (Maker key rotation is out of scope; today the maker key is
    ///         fixed once roles are locked, so this equals "registered".)
    function hasActiveCredential(bytes32 machineId) public view returns (bool) {
        Machine storage m = _machines[machineId];
        return m.registered && m.makerKeyHash == releases.roleKeyHash(releases.MAKER());
    }
}

// src/IncidentFeed.sol

/// @title IncidentFeed — sealed incident reports for a (demo) insurer (change order 10.4)
/// @notice For every recall, revocation, refused payment, fix publication and late fix acknowledgement, the
///         operator posts the hash of an incident report sealed with QoreSeal (ML-KEM-1024) to the insurer and the
///         auditor, signed with the operator's ML-DSA-87 key. One report per referenced transaction. The insurer's
///         ML-DSA-87 key (proof of possession) and ML-KEM-1024 key hash are registered here once, so anyone can
///         check who the reports are sealed to. The report content stays confidential; its existence, timing and
///         the transaction it is about are public.
contract IncidentFeed is PQAuth {
    bytes32 public constant REGISTER_INSURER_TYPEHASH =
        keccak256("RegisterInsurer(bytes32 insurerKeyHash,bytes32 insurerKemKeyHash)");
    bytes32 public constant POST_INCIDENT_TYPEHASH = keccak256(
        "PostIncident(bytes32 machineId,uint8 kind,bytes32 envelopeHash,bytes32 refTxHash,string uri,uint256 nonce,uint256 deadline)"
    );

    uint8 public constant KIND_RECALL = 1;
    uint8 public constant KIND_REVOCATION = 2;
    uint8 public constant KIND_REFUSED_PAYMENT = 3;
    uint8 public constant KIND_FIX_PUBLISHED = 4;
    uint8 public constant KIND_LATE_FIX_ACK = 5;

    struct Incident {
        bytes32 machineId; // 0 for fleet-wide events (recall, fix)
        uint8 kind;
        bytes32 envelopeHash; // keccak256 of the sealed report bytes
        string uri; // where the ciphertext is served
        uint64 postedAt;
    }

    ReleaseRegistry public immutable releases;
    address public immutable admin;
    bytes32 public insurerKeyHash;
    bytes32 public insurerKemKeyHash;
    mapping(bytes32 => Incident) internal _incidents; // refTxHash => report
    bytes32[] public refTxs;

    error NotAdmin();
    error InsurerAlreadySet();
    error InvalidKind();
    error DuplicateReport();
    error UnknownReport();

    event InsurerRegistered(bytes32 insurerKeyHash, bytes32 insurerKemKeyHash);
    event IncidentPosted(bytes32 indexed refTxHash, bytes32 indexed machineId, uint8 indexed kind, bytes32 envelopeHash, string uri);

    constructor(ReleaseRegistry releases_) {
        releases = releases_;
        admin = msg.sender;
    }

    /// @notice One-time: the insurer proves possession of its ML-DSA-87 key and names its ML-KEM-1024 key.
    function registerInsurer(bytes calldata insurerPubkey, bytes32 kemKeyHash, bytes calldata popSig) external {
        if (msg.sender != admin) revert NotAdmin();
        if (insurerKeyHash != bytes32(0)) revert InsurerAlreadySet();
        bytes32 kh = keccak256(insurerPubkey);
        _verifyPQ(insurerPubkey, kh, abi.encode(DOMAIN, block.chainid, address(this), REGISTER_INSURER_TYPEHASH, kh, kemKeyHash), popSig);
        insurerKeyHash = kh;
        insurerKemKeyHash = kemKeyHash;
        emit InsurerRegistered(kh, kemKeyHash);
    }

    function postIncident(
        bytes32 machineId,
        uint8 kind,
        bytes32 envelopeHash,
        bytes32 refTxHash,
        string calldata uri,
        bytes calldata operatorPubkey,
        uint256 nonce,
        uint256 deadline,
        bytes calldata sig
    ) external {
        if (kind < KIND_RECALL || kind > KIND_LATE_FIX_ACK) revert InvalidKind();
        if (_incidents[refTxHash].postedAt != 0) revert DuplicateReport();
        _checkDeadline(deadline);
        bytes32 opHash = releases.roleKeyHash(releases.OPERATOR());
        _useNonce(opHash, nonce);
        _verifyPQ(
            operatorPubkey,
            opHash,
            abi.encode(DOMAIN, block.chainid, address(this), POST_INCIDENT_TYPEHASH, machineId, kind, envelopeHash, refTxHash, uri, nonce, deadline),
            sig
        );
        _incidents[refTxHash] = Incident(machineId, kind, envelopeHash, uri, uint64(block.timestamp));
        refTxs.push(refTxHash);
        emit IncidentPosted(refTxHash, machineId, kind, envelopeHash, uri);
    }

    function getIncident(bytes32 refTxHash) external view returns (Incident memory i) {
        i = _incidents[refTxHash];
        if (i.postedAt == 0) revert UnknownReport();
    }

    /// @notice True when `envelope` is exactly the report posted for `refTxHash` (the insurer checks before opening).
    function matchesEnvelope(bytes32 refTxHash, bytes calldata envelope) external view returns (bool) {
        Incident storage i = _incidents[refTxHash];
        return i.postedAt != 0 && keccak256(envelope) == i.envelopeHash;
    }

    function incidentCount() external view returns (uint256) {
        return refTxs.length;
    }
}

// lib/openzeppelin-contracts/utils/math/Math.sol

// OpenZeppelin Contracts (last updated v5.6.0) (utils/math/Math.sol)

/**
 * @dev Standard math utilities missing in the Solidity language.
 */
library Math {
    enum Rounding {
        Floor, // Toward negative infinity
        Ceil, // Toward positive infinity
        Trunc, // Toward zero
        Expand // Away from zero
    }

    /**
     * @dev Return the 512-bit addition of two uint256.
     *
     * The result is stored in two 256 variables such that sum = high * 2²⁵⁶ + low.
     */
    function add512(uint256 a, uint256 b) internal pure returns (uint256 high, uint256 low) {
        assembly ("memory-safe") {
            low := add(a, b)
            high := lt(low, a)
        }
    }

    /**
     * @dev Return the 512-bit multiplication of two uint256.
     *
     * The result is stored in two 256 variables such that product = high * 2²⁵⁶ + low.
     */
    function mul512(uint256 a, uint256 b) internal pure returns (uint256 high, uint256 low) {
        // 512-bit multiply [high low] = x * y. Compute the product mod 2²⁵⁶ and mod 2²⁵⁶ - 1, then use
        // the Chinese Remainder Theorem to reconstruct the 512 bit result. The result is stored in two 256
        // variables such that product = high * 2²⁵⁶ + low.
        assembly ("memory-safe") {
            let mm := mulmod(a, b, not(0))
            low := mul(a, b)
            high := sub(sub(mm, low), lt(mm, low))
        }
    }

    /**
     * @dev Returns the addition of two unsigned integers, with a success flag (no overflow).
     */
    function tryAdd(uint256 a, uint256 b) internal pure returns (bool success, uint256 result) {
        unchecked {
            uint256 c = a + b;
            success = c >= a;
            result = c * SafeCast.toUint(success);
        }
    }

    /**
     * @dev Returns the subtraction of two unsigned integers, with a success flag (no overflow).
     */
    function trySub(uint256 a, uint256 b) internal pure returns (bool success, uint256 result) {
        unchecked {
            uint256 c = a - b;
            success = c <= a;
            result = c * SafeCast.toUint(success);
        }
    }

    /**
     * @dev Returns the multiplication of two unsigned integers, with a success flag (no overflow).
     */
    function tryMul(uint256 a, uint256 b) internal pure returns (bool success, uint256 result) {
        unchecked {
            uint256 c = a * b;
            assembly ("memory-safe") {
                // Only true when the multiplication doesn't overflow
                // (c / a == b) || (a == 0)
                success := or(eq(div(c, a), b), iszero(a))
            }
            // equivalent to: success ? c : 0
            result = c * SafeCast.toUint(success);
        }
    }

    /**
     * @dev Returns the division of two unsigned integers, with a success flag (no division by zero).
     */
    function tryDiv(uint256 a, uint256 b) internal pure returns (bool success, uint256 result) {
        unchecked {
            success = b > 0;
            assembly ("memory-safe") {
                // The `DIV` opcode returns zero when the denominator is 0.
                result := div(a, b)
            }
        }
    }

    /**
     * @dev Returns the remainder of dividing two unsigned integers, with a success flag (no division by zero).
     */
    function tryMod(uint256 a, uint256 b) internal pure returns (bool success, uint256 result) {
        unchecked {
            success = b > 0;
            assembly ("memory-safe") {
                // The `MOD` opcode returns zero when the denominator is 0.
                result := mod(a, b)
            }
        }
    }

    /**
     * @dev Unsigned saturating addition, bounds to `2²⁵⁶ - 1` instead of overflowing.
     */
    function saturatingAdd(uint256 a, uint256 b) internal pure returns (uint256) {
        (bool success, uint256 result) = tryAdd(a, b);
        return ternary(success, result, type(uint256).max);
    }

    /**
     * @dev Unsigned saturating subtraction, bounds to zero instead of overflowing.
     */
    function saturatingSub(uint256 a, uint256 b) internal pure returns (uint256) {
        (, uint256 result) = trySub(a, b);
        return result;
    }

    /**
     * @dev Unsigned saturating multiplication, bounds to `2²⁵⁶ - 1` instead of overflowing.
     */
    function saturatingMul(uint256 a, uint256 b) internal pure returns (uint256) {
        (bool success, uint256 result) = tryMul(a, b);
        return ternary(success, result, type(uint256).max);
    }

    /**
     * @dev Branchless ternary evaluation for `condition ? a : b`. Gas costs are constant.
     *
     * IMPORTANT: This function may reduce bytecode size and consume less gas when used standalone.
     * However, the compiler may optimize Solidity ternary operations (i.e. `condition ? a : b`) to only compute
     * one branch when needed, making this function more expensive.
     */
    function ternary(bool condition, uint256 a, uint256 b) internal pure returns (uint256) {
        unchecked {
            // branchless ternary works because:
            // b ^ (a ^ b) == a
            // b ^ 0 == b
            return b ^ ((a ^ b) * SafeCast.toUint(condition));
        }
    }

    /**
     * @dev Returns the largest of two numbers.
     */
    function max(uint256 a, uint256 b) internal pure returns (uint256) {
        return ternary(a > b, a, b);
    }

    /**
     * @dev Returns the smallest of two numbers.
     */
    function min(uint256 a, uint256 b) internal pure returns (uint256) {
        return ternary(a < b, a, b);
    }

    /**
     * @dev Returns the average of two numbers. The result is rounded towards
     * zero.
     */
    function average(uint256 a, uint256 b) internal pure returns (uint256) {
        unchecked {
            // (a + b) / 2 can overflow.
            return (a & b) + (a ^ b) / 2;
        }
    }

    /**
     * @dev Returns the ceiling of the division of two numbers.
     *
     * This differs from standard division with `/` in that it rounds towards infinity instead
     * of rounding towards zero.
     */
    function ceilDiv(uint256 a, uint256 b) internal pure returns (uint256) {
        if (b == 0) {
            // Guarantee the same behavior as in a regular Solidity division.
            Panic.panic(Panic.DIVISION_BY_ZERO);
        }

        // The following calculation ensures accurate ceiling division without overflow.
        // Since a is non-zero, (a - 1) / b will not overflow.
        // The largest possible result occurs when (a - 1) / b is type(uint256).max,
        // but the largest value we can obtain is type(uint256).max - 1, which happens
        // when a = type(uint256).max and b = 1.
        unchecked {
            return SafeCast.toUint(a > 0) * ((a - 1) / b + 1);
        }
    }

    /**
     * @dev Calculates floor(x * y / denominator) with full precision. Throws if result overflows a uint256 or
     * denominator == 0.
     *
     * Original credit to Remco Bloemen under MIT license (https://xn--2-umb.com/21/muldiv) with further edits by
     * Uniswap Labs also under MIT license.
     */
    function mulDiv(uint256 x, uint256 y, uint256 denominator) internal pure returns (uint256 result) {
        unchecked {
            (uint256 high, uint256 low) = mul512(x, y);

            // Handle non-overflow cases, 256 by 256 division.
            if (high == 0) {
                // Solidity will revert if denominator == 0, unlike the div opcode on its own.
                // The surrounding unchecked block does not change this fact.
                // See https://docs.soliditylang.org/en/latest/control-structures.html#checked-or-unchecked-arithmetic.
                return low / denominator;
            }

            // Make sure the result is less than 2²⁵⁶. Also prevents denominator == 0.
            if (denominator <= high) {
                Panic.panic(ternary(denominator == 0, Panic.DIVISION_BY_ZERO, Panic.UNDER_OVERFLOW));
            }

            ///////////////////////////////////////////////
            // 512 by 256 division.
            ///////////////////////////////////////////////

            // Make division exact by subtracting the remainder from [high low].
            uint256 remainder;
            assembly ("memory-safe") {
                // Compute remainder using mulmod.
                remainder := mulmod(x, y, denominator)

                // Subtract 256 bit number from 512 bit number.
                high := sub(high, gt(remainder, low))
                low := sub(low, remainder)
            }

            // Factor powers of two out of denominator and compute largest power of two divisor of denominator.
            // Always >= 1. See https://cs.stackexchange.com/q/138556/92363.

            uint256 twos = denominator & (0 - denominator);
            assembly ("memory-safe") {
                // Divide denominator by twos.
                denominator := div(denominator, twos)

                // Divide [high low] by twos.
                low := div(low, twos)

                // Flip twos such that it is 2²⁵⁶ / twos. If twos is zero, then it becomes one.
                twos := add(div(sub(0, twos), twos), 1)
            }

            // Shift in bits from high into low.
            low |= high * twos;

            // Invert denominator mod 2²⁵⁶. Now that denominator is an odd number, it has an inverse modulo 2²⁵⁶ such
            // that denominator * inv ≡ 1 mod 2²⁵⁶. Compute the inverse by starting with a seed that is correct for
            // four bits. That is, denominator * inv ≡ 1 mod 2⁴.
            uint256 inverse = (3 * denominator) ^ 2;

            // Use the Newton-Raphson iteration to improve the precision. Thanks to Hensel's lifting lemma, this also
            // works in modular arithmetic, doubling the correct bits in each step.
            inverse *= 2 - denominator * inverse; // inverse mod 2⁸
            inverse *= 2 - denominator * inverse; // inverse mod 2¹⁶
            inverse *= 2 - denominator * inverse; // inverse mod 2³²
            inverse *= 2 - denominator * inverse; // inverse mod 2⁶⁴
            inverse *= 2 - denominator * inverse; // inverse mod 2¹²⁸
            inverse *= 2 - denominator * inverse; // inverse mod 2²⁵⁶

            // Because the division is now exact we can divide by multiplying with the modular inverse of denominator.
            // This will give us the correct result modulo 2²⁵⁶. Since the preconditions guarantee that the outcome is
            // less than 2²⁵⁶, this is the final result. We don't need to compute the high bits of the result and high
            // is no longer required.
            result = low * inverse;
            return result;
        }
    }

    /**
     * @dev Calculates x * y / denominator with full precision, following the selected rounding direction.
     */
    function mulDiv(uint256 x, uint256 y, uint256 denominator, Rounding rounding) internal pure returns (uint256) {
        return mulDiv(x, y, denominator) + SafeCast.toUint(unsignedRoundsUp(rounding) && mulmod(x, y, denominator) > 0);
    }

    /**
     * @dev Calculates floor(x * y >> n) with full precision. Throws if result overflows a uint256.
     */
    function mulShr(uint256 x, uint256 y, uint8 n) internal pure returns (uint256 result) {
        unchecked {
            (uint256 high, uint256 low) = mul512(x, y);
            if (high >= 1 << n) {
                Panic.panic(Panic.UNDER_OVERFLOW);
            }
            return (high << (256 - n)) | (low >> n);
        }
    }

    /**
     * @dev Calculates x * y >> n with full precision, following the selected rounding direction.
     */
    function mulShr(uint256 x, uint256 y, uint8 n, Rounding rounding) internal pure returns (uint256) {
        return mulShr(x, y, n) + SafeCast.toUint(unsignedRoundsUp(rounding) && mulmod(x, y, 1 << n) > 0);
    }

    /**
     * @dev Calculate the modular multiplicative inverse of a number in Z/nZ.
     *
     * If n is a prime, then Z/nZ is a field. In that case all elements are inversible, except 0.
     * If n is not a prime, then Z/nZ is not a field, and some elements might not be inversible.
     *
     * If the input value is not inversible, 0 is returned.
     *
     * NOTE: If you know for sure that n is (big) a prime, it may be cheaper to use Fermat's little theorem and get the
     * inverse using `Math.modExp(a, n - 2, n)`. See {invModPrime}.
     */
    function invMod(uint256 a, uint256 n) internal pure returns (uint256) {
        unchecked {
            if (n == 0) return 0;

            // The inverse modulo is calculated using the Extended Euclidean Algorithm (iterative version)
            // Used to compute integers x and y such that: ax + ny = gcd(a, n).
            // When the gcd is 1, then the inverse of a modulo n exists and it's x.
            // ax + ny = 1
            // ax = 1 + (-y)n
            // ax ≡ 1 (mod n) # x is the inverse of a modulo n

            // If the remainder is 0 the gcd is n right away.
            uint256 remainder = a % n;
            uint256 gcd = n;

            // Therefore the initial coefficients are:
            // ax + ny = gcd(a, n) = n
            // 0a + 1n = n
            int256 x = 0;
            int256 y = 1;

            while (remainder != 0) {
                uint256 quotient = gcd / remainder;

                (gcd, remainder) = (
                    // The old remainder is the next gcd to try.
                    remainder,
                    // Compute the next remainder.
                    // Can't overflow given that (a % gcd) * (gcd // (a % gcd)) <= gcd
                    // where gcd is at most n (capped to type(uint256).max)
                    gcd - remainder * quotient
                );

                (x, y) = (
                    // Increment the coefficient of a.
                    y,
                    // Decrement the coefficient of n.
                    // Can overflow, but the result is casted to uint256 so that the
                    // next value of y is "wrapped around" to a value between 0 and n - 1.
                    x - y * int256(quotient)
                );
            }

            if (gcd != 1) return 0; // No inverse exists.
            return ternary(x < 0, n - uint256(-x), uint256(x)); // Wrap the result if it's negative.
        }
    }

    /**
     * @dev Variant of {invMod}. More efficient, but only works if `p` is known to be a prime greater than `2`.
     *
     * From https://en.wikipedia.org/wiki/Fermat%27s_little_theorem[Fermat's little theorem], we know that if p is
     * prime, then `a**(p-1) ≡ 1 mod p`. As a consequence, we have `a * a**(p-2) ≡ 1 mod p`, which means that
     * `a**(p-2)` is the modular multiplicative inverse of a in Fp.
     *
     * NOTE: this function does NOT check that `p` is a prime greater than `2`.
     */
    function invModPrime(uint256 a, uint256 p) internal view returns (uint256) {
        unchecked {
            return Math.modExp(a, p - 2, p);
        }
    }

    /**
     * @dev Returns the modular exponentiation of the specified base, exponent and modulus (b ** e % m)
     *
     * Requirements:
     * - modulus can't be zero
     * - underlying staticcall to precompile must succeed
     *
     * IMPORTANT: The result is only valid if the underlying call succeeds. When using this function, make
     * sure the chain you're using it on supports the precompiled contract for modular exponentiation
     * at address 0x05 as specified in https://eips.ethereum.org/EIPS/eip-198[EIP-198]. Otherwise,
     * the underlying function will succeed given the lack of a revert, but the result may be incorrectly
     * interpreted as 0.
     */
    function modExp(uint256 b, uint256 e, uint256 m) internal view returns (uint256) {
        (bool success, uint256 result) = tryModExp(b, e, m);
        if (!success) {
            Panic.panic(Panic.DIVISION_BY_ZERO);
        }
        return result;
    }

    /**
     * @dev Returns the modular exponentiation of the specified base, exponent and modulus (b ** e % m).
     * It includes a success flag indicating if the operation succeeded. Operation will be marked as failed if trying
     * to operate modulo 0 or if the underlying precompile reverted.
     *
     * IMPORTANT: The result is only valid if the success flag is true. When using this function, make sure the chain
     * you're using it on supports the precompiled contract for modular exponentiation at address 0x05 as specified in
     * https://eips.ethereum.org/EIPS/eip-198[EIP-198]. Otherwise, the underlying function will succeed given the lack
     * of a revert, but the result may be incorrectly interpreted as 0.
     */
    function tryModExp(uint256 b, uint256 e, uint256 m) internal view returns (bool success, uint256 result) {
        if (m == 0) return (false, 0);
        assembly ("memory-safe") {
            let ptr := mload(0x40)
            // | Offset    | Content    | Content (Hex)                                                      |
            // |-----------|------------|--------------------------------------------------------------------|
            // | 0x00:0x1f | size of b  | 0x0000000000000000000000000000000000000000000000000000000000000020 |
            // | 0x20:0x3f | size of e  | 0x0000000000000000000000000000000000000000000000000000000000000020 |
            // | 0x40:0x5f | size of m  | 0x0000000000000000000000000000000000000000000000000000000000000020 |
            // | 0x60:0x7f | value of b | 0x<.............................................................b> |
            // | 0x80:0x9f | value of e | 0x<.............................................................e> |
            // | 0xa0:0xbf | value of m | 0x<.............................................................m> |
            mstore(ptr, 0x20)
            mstore(add(ptr, 0x20), 0x20)
            mstore(add(ptr, 0x40), 0x20)
            mstore(add(ptr, 0x60), b)
            mstore(add(ptr, 0x80), e)
            mstore(add(ptr, 0xa0), m)

            // Given the result < m, it's guaranteed to fit in 32 bytes,
            // so we can use the memory scratch space located at offset 0.
            success := staticcall(gas(), 0x05, ptr, 0xc0, 0x00, 0x20)
            result := mload(0x00)
        }
    }

    /**
     * @dev Variant of {modExp} that supports inputs of arbitrary length.
     */
    function modExp(bytes memory b, bytes memory e, bytes memory m) internal view returns (bytes memory) {
        (bool success, bytes memory result) = tryModExp(b, e, m);
        if (!success) {
            Panic.panic(Panic.DIVISION_BY_ZERO);
        }
        return result;
    }

    /**
     * @dev Variant of {tryModExp} that supports inputs of arbitrary length.
     */
    function tryModExp(
        bytes memory b,
        bytes memory e,
        bytes memory m
    ) internal view returns (bool success, bytes memory result) {
        if (_zeroBytes(m)) return (false, new bytes(0));

        uint256 mLen = m.length;

        // Encode call args in result and move the free memory pointer
        result = abi.encodePacked(b.length, e.length, mLen, b, e, m);

        assembly ("memory-safe") {
            let dataPtr := add(result, 0x20)
            // Write result on top of args to avoid allocating extra memory.
            success := staticcall(gas(), 0x05, dataPtr, mload(result), dataPtr, mLen)
            // Overwrite the length.
            // result.length > returndatasize() is guaranteed because returndatasize() == m.length
            mstore(result, mLen)
            // Set the memory pointer after the returned data.
            mstore(0x40, add(dataPtr, mLen))
        }
    }

    /**
     * @dev Returns whether the provided byte array is zero.
     */
    function _zeroBytes(bytes memory buffer) private pure returns (bool) {
        uint256 chunk;
        for (uint256 i = 0; i < buffer.length; i += 0x20) {
            // See _unsafeReadBytesOffset from utils/Bytes.sol
            assembly ("memory-safe") {
                chunk := mload(add(add(buffer, 0x20), i))
            }
            if (chunk >> (8 * saturatingSub(i + 0x20, buffer.length)) != 0) {
                return false;
            }
        }
        return true;
    }

    /**
     * @dev Returns the square root of a number. If the number is not a perfect square, the value is rounded
     * towards zero.
     *
     * This method is based on Newton's method for computing square roots; the algorithm is restricted to only
     * using integer operations.
     */
    function sqrt(uint256 a) internal pure returns (uint256) {
        unchecked {
            // Take care of easy edge cases when a == 0 or a == 1
            if (a <= 1) {
                return a;
            }

            // In this function, we use Newton's method to get a root of `f(x) := x² - a`. It involves building a
            // sequence x_n that converges toward sqrt(a). For each iteration x_n, we also define the error between
            // the current value as `ε_n = | x_n - sqrt(a) |`.
            //
            // For our first estimation, we consider `e` the smallest power of 2 which is bigger than the square root
            // of the target. (i.e. `2**(e-1) ≤ sqrt(a) < 2**e`). We know that `e ≤ 128` because `(2¹²⁸)² = 2²⁵⁶` is
            // bigger than any uint256.
            //
            // By noticing that
            // `2**(e-1) ≤ sqrt(a) < 2**e → (2**(e-1))² ≤ a < (2**e)² → 2**(2*e-2) ≤ a < 2**(2*e)`
            // we can deduce that `e - 1` is `log2(a) / 2`. We can thus compute `x_n = 2**(e-1)` using a method similar
            // to the msb function.
            uint256 aa = a;
            uint256 xn = 1;

            if (aa >= (1 << 128)) {
                aa >>= 128;
                xn <<= 64;
            }
            if (aa >= (1 << 64)) {
                aa >>= 64;
                xn <<= 32;
            }
            if (aa >= (1 << 32)) {
                aa >>= 32;
                xn <<= 16;
            }
            if (aa >= (1 << 16)) {
                aa >>= 16;
                xn <<= 8;
            }
            if (aa >= (1 << 8)) {
                aa >>= 8;
                xn <<= 4;
            }
            if (aa >= (1 << 4)) {
                aa >>= 4;
                xn <<= 2;
            }
            if (aa >= (1 << 2)) {
                xn <<= 1;
            }

            // We now have x_n such that `x_n = 2**(e-1) ≤ sqrt(a) < 2**e = 2 * x_n`. This implies ε_n ≤ 2**(e-1).
            //
            // We can refine our estimation by noticing that the middle of that interval minimizes the error.
            // If we move x_n to equal 2**(e-1) + 2**(e-2), then we reduce the error to ε_n ≤ 2**(e-2).
            // This is going to be our x_0 (and ε_0)
            xn = (3 * xn) >> 1; // ε_0 := | x_0 - sqrt(a) | ≤ 2**(e-2)

            // From here, Newton's method give us:
            // x_{n+1} = (x_n + a / x_n) / 2
            //
            // One should note that:
            // x_{n+1}² - a = ((x_n + a / x_n) / 2)² - a
            //              = ((x_n² + a) / (2 * x_n))² - a
            //              = (x_n⁴ + 2 * a * x_n² + a²) / (4 * x_n²) - a
            //              = (x_n⁴ + 2 * a * x_n² + a² - 4 * a * x_n²) / (4 * x_n²)
            //              = (x_n⁴ - 2 * a * x_n² + a²) / (4 * x_n²)
            //              = (x_n² - a)² / (2 * x_n)²
            //              = ((x_n² - a) / (2 * x_n))²
            //              ≥ 0
            // Which proves that for all n ≥ 1, sqrt(a) ≤ x_n
            //
            // This gives us the proof of quadratic convergence of the sequence:
            // ε_{n+1} = | x_{n+1} - sqrt(a) |
            //         = | (x_n + a / x_n) / 2 - sqrt(a) |
            //         = | (x_n² + a - 2*x_n*sqrt(a)) / (2 * x_n) |
            //         = | (x_n - sqrt(a))² / (2 * x_n) |
            //         = | ε_n² / (2 * x_n) |
            //         = ε_n² / | (2 * x_n) |
            //
            // For the first iteration, we have a special case where x_0 is known:
            // ε_1 = ε_0² / | (2 * x_0) |
            //     ≤ (2**(e-2))² / (2 * (2**(e-1) + 2**(e-2)))
            //     ≤ 2**(2*e-4) / (3 * 2**(e-1))
            //     ≤ 2**(e-3) / 3
            //     ≤ 2**(e-3-log2(3))
            //     ≤ 2**(e-4.5)
            //
            // For the following iterations, we use the fact that, 2**(e-1) ≤ sqrt(a) ≤ x_n:
            // ε_{n+1} = ε_n² / | (2 * x_n) |
            //         ≤ (2**(e-k))² / (2 * 2**(e-1))
            //         ≤ 2**(2*e-2*k) / 2**e
            //         ≤ 2**(e-2*k)
            xn = (xn + a / xn) >> 1; // ε_1 := | x_1 - sqrt(a) | ≤ 2**(e-4.5)  -- special case, see above
            xn = (xn + a / xn) >> 1; // ε_2 := | x_2 - sqrt(a) | ≤ 2**(e-9)    -- general case with k = 4.5
            xn = (xn + a / xn) >> 1; // ε_3 := | x_3 - sqrt(a) | ≤ 2**(e-18)   -- general case with k = 9
            xn = (xn + a / xn) >> 1; // ε_4 := | x_4 - sqrt(a) | ≤ 2**(e-36)   -- general case with k = 18
            xn = (xn + a / xn) >> 1; // ε_5 := | x_5 - sqrt(a) | ≤ 2**(e-72)   -- general case with k = 36
            xn = (xn + a / xn) >> 1; // ε_6 := | x_6 - sqrt(a) | ≤ 2**(e-144)  -- general case with k = 72

            // Because e ≤ 128 (as discussed during the first estimation phase), we know have reached a precision
            // ε_6 ≤ 2**(e-144) < 1. Given we're operating on integers, then we can ensure that xn is now either
            // sqrt(a) or sqrt(a) + 1.
            return xn - SafeCast.toUint(xn > a / xn);
        }
    }

    /**
     * @dev Calculates sqrt(a), following the selected rounding direction.
     */
    function sqrt(uint256 a, Rounding rounding) internal pure returns (uint256) {
        unchecked {
            uint256 result = sqrt(a);
            return result + SafeCast.toUint(unsignedRoundsUp(rounding) && result * result < a);
        }
    }

    /**
     * @dev Return the log in base 2 of a positive value rounded towards zero.
     * Returns 0 if given 0.
     */
    function log2(uint256 x) internal pure returns (uint256 r) {
        // If value has upper 128 bits set, log2 result is at least 128
        r = SafeCast.toUint(x > 0xffffffffffffffffffffffffffffffff) << 7;
        // If upper 64 bits of 128-bit half set, add 64 to result
        r |= SafeCast.toUint((x >> r) > 0xffffffffffffffff) << 6;
        // If upper 32 bits of 64-bit half set, add 32 to result
        r |= SafeCast.toUint((x >> r) > 0xffffffff) << 5;
        // If upper 16 bits of 32-bit half set, add 16 to result
        r |= SafeCast.toUint((x >> r) > 0xffff) << 4;
        // If upper 8 bits of 16-bit half set, add 8 to result
        r |= SafeCast.toUint((x >> r) > 0xff) << 3;
        // If upper 4 bits of 8-bit half set, add 4 to result
        r |= SafeCast.toUint((x >> r) > 0xf) << 2;

        // Shifts value right by the current result and use it as an index into this lookup table:
        //
        // | x (4 bits) |  index  | table[index] = MSB position |
        // |------------|---------|-----------------------------|
        // |    0000    |    0    |        table[0] = 0         |
        // |    0001    |    1    |        table[1] = 0         |
        // |    0010    |    2    |        table[2] = 1         |
        // |    0011    |    3    |        table[3] = 1         |
        // |    0100    |    4    |        table[4] = 2         |
        // |    0101    |    5    |        table[5] = 2         |
        // |    0110    |    6    |        table[6] = 2         |
        // |    0111    |    7    |        table[7] = 2         |
        // |    1000    |    8    |        table[8] = 3         |
        // |    1001    |    9    |        table[9] = 3         |
        // |    1010    |   10    |        table[10] = 3        |
        // |    1011    |   11    |        table[11] = 3        |
        // |    1100    |   12    |        table[12] = 3        |
        // |    1101    |   13    |        table[13] = 3        |
        // |    1110    |   14    |        table[14] = 3        |
        // |    1111    |   15    |        table[15] = 3        |
        //
        // The lookup table is represented as a 32-byte value with the MSB positions for 0-15 in the first 16 bytes (most significant half).
        assembly ("memory-safe") {
            r := or(r, byte(shr(r, x), 0x0000010102020202030303030303030300000000000000000000000000000000))
        }
    }

    /**
     * @dev Return the log in base 2, following the selected rounding direction, of a positive value.
     * Returns 0 if given 0.
     */
    function log2(uint256 value, Rounding rounding) internal pure returns (uint256) {
        unchecked {
            uint256 result = log2(value);
            return result + SafeCast.toUint(unsignedRoundsUp(rounding) && 1 << result < value);
        }
    }

    /**
     * @dev Return the log in base 10 of a positive value rounded towards zero.
     * Returns 0 if given 0.
     */
    function log10(uint256 value) internal pure returns (uint256) {
        uint256 result = 0;
        unchecked {
            if (value >= 10 ** 64) {
                value /= 10 ** 64;
                result += 64;
            }
            if (value >= 10 ** 32) {
                value /= 10 ** 32;
                result += 32;
            }
            if (value >= 10 ** 16) {
                value /= 10 ** 16;
                result += 16;
            }
            if (value >= 10 ** 8) {
                value /= 10 ** 8;
                result += 8;
            }
            if (value >= 10 ** 4) {
                value /= 10 ** 4;
                result += 4;
            }
            if (value >= 10 ** 2) {
                value /= 10 ** 2;
                result += 2;
            }
            if (value >= 10 ** 1) {
                result += 1;
            }
        }
        return result;
    }

    /**
     * @dev Return the log in base 10, following the selected rounding direction, of a positive value.
     * Returns 0 if given 0.
     */
    function log10(uint256 value, Rounding rounding) internal pure returns (uint256) {
        unchecked {
            uint256 result = log10(value);
            return result + SafeCast.toUint(unsignedRoundsUp(rounding) && 10 ** result < value);
        }
    }

    /**
     * @dev Return the log in base 256 of a positive value rounded towards zero.
     * Returns 0 if given 0.
     *
     * Adding one to the result gives the number of pairs of hex symbols needed to represent `value` as a hex string.
     */
    function log256(uint256 x) internal pure returns (uint256 r) {
        // If value has upper 128 bits set, log2 result is at least 128
        r = SafeCast.toUint(x > 0xffffffffffffffffffffffffffffffff) << 7;
        // If upper 64 bits of 128-bit half set, add 64 to result
        r |= SafeCast.toUint((x >> r) > 0xffffffffffffffff) << 6;
        // If upper 32 bits of 64-bit half set, add 32 to result
        r |= SafeCast.toUint((x >> r) > 0xffffffff) << 5;
        // If upper 16 bits of 32-bit half set, add 16 to result
        r |= SafeCast.toUint((x >> r) > 0xffff) << 4;
        // Add 1 if upper 8 bits of 16-bit half set, and divide accumulated result by 8
        return (r >> 3) | SafeCast.toUint((x >> r) > 0xff);
    }

    /**
     * @dev Return the log in base 256, following the selected rounding direction, of a positive value.
     * Returns 0 if given 0.
     */
    function log256(uint256 value, Rounding rounding) internal pure returns (uint256) {
        unchecked {
            uint256 result = log256(value);
            return result + SafeCast.toUint(unsignedRoundsUp(rounding) && 1 << (result << 3) < value);
        }
    }

    /**
     * @dev Returns whether a provided rounding mode is considered rounding up for unsigned integers.
     */
    function unsignedRoundsUp(Rounding rounding) internal pure returns (bool) {
        return uint8(rounding) % 2 == 1;
    }

    /**
     * @dev Counts the number of leading zero bits in a uint256.
     */
    function clz(uint256 x) internal pure returns (uint256) {
        return ternary(x == 0, 256, 255 - log2(x));
    }
}

// src/Attestation.sol

/// @title Attestation — on-chain challenge, ML-DSA-87 answer over (challenge, firmware version, manifest hash)
/// @notice The contract issues a single-use challenge that expires after `challengeBlocks` blocks. The machine
///         answers with an ML-DSA-87 signature over the challenge, the version it runs and the MANIFEST HASH of
///         the software it actually runs (the VPS agents hash their own built artifact at start-up). Both must
///         match an approved, non-revoked release of the machine's device class.
///         v3 (9.1): attesting a release recalled with severity 2, or any version at or below the class's recall
///         floor, reverts ReleaseRecalled — machines recover only with a strictly newer approved release.
contract Attestation is PQAuth {
    bytes32 public constant ATTEST_TYPEHASH =
        keccak256("Attest(bytes32 machineId,uint32 version,bytes32 manifestHash,bytes32 challenge)");

    struct Challenge {
        bytes32 machineId;
        uint64 expiresAtBlock;
        bool used;
    }

    ReleaseRegistry public immutable releases;
    FleetRegistry public immutable fleet;
    uint64 public immutable challengeBlocks;

    uint256 public challengeCounter;
    mapping(bytes32 => Challenge) public challenges;
    mapping(bytes32 => uint64) public lastFreshAt; // machineId => block.timestamp of last good attestation
    mapping(bytes32 => uint32) public firmwareVersion; // machineId => attested version
    mapping(bytes32 => bytes32) public firmwareManifest; // machineId => attested manifest hash
    mapping(bytes32 => uint256) public lastReleaseId; // machineId => releaseId it last attested

    error UnknownMachine();
    error MachineRevoked();
    error UnknownChallenge();
    error ChallengeUsed();
    error ChallengeExpired(uint64 expiresAtBlock);
    error FirmwareNotApproved(uint32 version);
    error ReleaseRecalled();

    event ChallengeIssued(bytes32 indexed machineId, bytes32 challenge, uint64 expiresAtBlock);
    event Attested(bytes32 indexed machineId, uint32 version, bytes32 manifestHash, bytes32 challenge);

    constructor(ReleaseRegistry releases_, FleetRegistry fleet_, uint64 challengeBlocks_) {
        releases = releases_;
        fleet = fleet_;
        challengeBlocks = challengeBlocks_;
    }

    function requestChallenge(bytes32 machineId) external returns (bytes32 challenge) {
        FleetRegistry.Machine memory m = fleet.getMachine(machineId);
        if (!m.registered) revert UnknownMachine();
        if (m.revoked) revert MachineRevoked();
        challenge = keccak256(abi.encode(machineId, block.number, challengeCounter++, address(this)));
        uint64 expires = uint64(block.number) + challengeBlocks;
        challenges[challenge] = Challenge(machineId, expires, false);
        emit ChallengeIssued(machineId, challenge, expires);
    }

    function submitAttestation(
        bytes32 machineId,
        uint32 version,
        bytes32 manifestHash,
        bytes32 challenge,
        bytes calldata machinePubkey,
        bytes calldata sig
    ) external {
        FleetRegistry.Machine memory m = fleet.getMachine(machineId);
        if (!m.registered) revert UnknownMachine();
        if (m.revoked) revert MachineRevoked();
        Challenge storage c = challenges[challenge];
        if (c.machineId != machineId) revert UnknownChallenge();
        if (c.used) revert ChallengeUsed();
        if (block.number > c.expiresAtBlock) revert ChallengeExpired(c.expiresAtBlock);
        bytes32 approved = releases.approvedManifest(m.deviceClass, version);
        if (approved == bytes32(0) || approved != manifestHash) revert FirmwareNotApproved(version);
        (, uint256 releaseId) = releases.approvedReleaseId(m.deviceClass, version);
        if (releases.isBlockedByRecall(releaseId) || version <= releases.recallFloor(m.deviceClass)) revert ReleaseRecalled();
        _verifyPQ(
            machinePubkey,
            m.machineKeyHash,
            abi.encode(DOMAIN, block.chainid, address(this), ATTEST_TYPEHASH, machineId, version, manifestHash, challenge),
            sig
        );
        c.used = true;
        lastFreshAt[machineId] = uint64(block.timestamp);
        firmwareVersion[machineId] = version;
        firmwareManifest[machineId] = manifestHash;
        lastReleaseId[machineId] = releaseId;
        emit Attested(machineId, version, manifestHash, challenge);
    }
}

// lib/openzeppelin-contracts/utils/Bytes.sol

// OpenZeppelin Contracts (last updated v5.6.0) (utils/Bytes.sol)

/**
 * @dev Bytes operations.
 */
library Bytes {
    /**
     * @dev Forward search for `s` in `buffer`
     * * If `s` is present in the buffer, returns the index of the first instance
     * * If `s` is not present in the buffer, returns type(uint256).max
     *
     * NOTE: replicates the behavior of https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Array/indexOf[Javascript's `Array.indexOf`]
     */
    function indexOf(bytes memory buffer, bytes1 s) internal pure returns (uint256) {
        return indexOf(buffer, s, 0);
    }

    /**
     * @dev Forward search for `s` in `buffer` starting at position `pos`
     * * If `s` is present in the buffer (at or after `pos`), returns the index of the next instance
     * * If `s` is not present in the buffer (at or after `pos`), returns type(uint256).max
     *
     * NOTE: replicates the behavior of https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Array/indexOf[Javascript's `Array.indexOf`]
     */
    function indexOf(bytes memory buffer, bytes1 s, uint256 pos) internal pure returns (uint256) {
        uint256 length = buffer.length;
        for (uint256 i = pos; i < length; ++i) {
            if (bytes1(_unsafeReadBytesOffset(buffer, i)) == s) {
                return i;
            }
        }
        return type(uint256).max;
    }

    /**
     * @dev Backward search for `s` in `buffer`
     * * If `s` is present in the buffer, returns the index of the last instance
     * * If `s` is not present in the buffer, returns type(uint256).max
     *
     * NOTE: replicates the behavior of https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Array/lastIndexOf[Javascript's `Array.lastIndexOf`]
     */
    function lastIndexOf(bytes memory buffer, bytes1 s) internal pure returns (uint256) {
        return lastIndexOf(buffer, s, type(uint256).max);
    }

    /**
     * @dev Backward search for `s` in `buffer` starting at position `pos`
     * * If `s` is present in the buffer (at or before `pos`), returns the index of the previous instance
     * * If `s` is not present in the buffer (at or before `pos`), returns type(uint256).max
     *
     * NOTE: replicates the behavior of https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Array/lastIndexOf[Javascript's `Array.lastIndexOf`]
     */
    function lastIndexOf(bytes memory buffer, bytes1 s, uint256 pos) internal pure returns (uint256) {
        unchecked {
            uint256 length = buffer.length;
            for (uint256 i = Math.min(Math.saturatingAdd(pos, 1), length); i > 0; --i) {
                if (bytes1(_unsafeReadBytesOffset(buffer, i - 1)) == s) {
                    return i - 1;
                }
            }
            return type(uint256).max;
        }
    }

    /**
     * @dev Copies the content of `buffer`, from `start` (included) to the end of `buffer` into a new bytes object in
     * memory.
     *
     * NOTE: replicates the behavior of https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Array/slice[Javascript's `Array.slice`]
     */
    function slice(bytes memory buffer, uint256 start) internal pure returns (bytes memory) {
        return slice(buffer, start, buffer.length);
    }

    /**
     * @dev Copies the content of `buffer`, from `start` (included) to `end` (excluded) into a new bytes object in
     * memory. The `end` argument is truncated to the length of the `buffer`.
     *
     * NOTE: replicates the behavior of https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Array/slice[Javascript's `Array.slice`]
     */
    function slice(bytes memory buffer, uint256 start, uint256 end) internal pure returns (bytes memory) {
        // sanitize
        end = Math.min(end, buffer.length);
        start = Math.min(start, end);

        // allocate and copy
        bytes memory result = new bytes(end - start);
        assembly ("memory-safe") {
            mcopy(add(result, 0x20), add(add(buffer, 0x20), start), sub(end, start))
        }

        return result;
    }

    /**
     * @dev Moves the content of `buffer`, from `start` (included) to the end of `buffer` to the start of that buffer,
     * and shrinks the buffer length accordingly, effectively overriding the content of buffer with buffer[start:].
     *
     * NOTE: This function modifies the provided buffer in place. If you need to preserve the original buffer, use {slice} instead
     */
    function splice(bytes memory buffer, uint256 start) internal pure returns (bytes memory) {
        return splice(buffer, start, buffer.length);
    }

    /**
     * @dev Moves the content of `buffer`, from `start` (included) to `end` (excluded) to the start of that buffer,
     * and shrinks the buffer length accordingly, effectively overriding the content of buffer with buffer[start:end].
     * The `end` argument is truncated to the length of the `buffer`.
     *
     * NOTE: This function modifies the provided buffer in place. If you need to preserve the original buffer, use {slice} instead
     */
    function splice(bytes memory buffer, uint256 start, uint256 end) internal pure returns (bytes memory) {
        // sanitize
        end = Math.min(end, buffer.length);
        start = Math.min(start, end);

        // move and resize
        assembly ("memory-safe") {
            mcopy(add(buffer, 0x20), add(add(buffer, 0x20), start), sub(end, start))
            mstore(buffer, sub(end, start))
        }

        return buffer;
    }

    /**
     * @dev Replaces bytes in `buffer` starting at `pos` with all bytes from `replacement`.
     *
     * Parameters are clamped to valid ranges (i.e. `pos` is clamped to `[0, buffer.length]`).
     * If `pos >= buffer.length`, no replacement occurs and the buffer is returned unchanged.
     *
     * NOTE: This function modifies the provided buffer in place.
     */
    function replace(bytes memory buffer, uint256 pos, bytes memory replacement) internal pure returns (bytes memory) {
        return replace(buffer, pos, replacement, 0, replacement.length);
    }

    /**
     * @dev Replaces bytes in `buffer` starting at `pos` with bytes from `replacement` starting at `offset`.
     * Copies at most `length` bytes from `replacement` to `buffer`.
     *
     * Parameters are clamped to valid ranges (i.e. `pos` is clamped to `[0, buffer.length]`, `offset` is
     * clamped to `[0, replacement.length]`, and `length` is clamped to `min(length, replacement.length - offset,
     * buffer.length - pos))`. If `pos >= buffer.length` or `offset >= replacement.length`, no replacement occurs
     * and the buffer is returned unchanged.
     *
     * NOTE: This function modifies the provided buffer in place.
     */
    function replace(
        bytes memory buffer,
        uint256 pos,
        bytes memory replacement,
        uint256 offset,
        uint256 length
    ) internal pure returns (bytes memory) {
        // sanitize
        pos = Math.min(pos, buffer.length);
        offset = Math.min(offset, replacement.length);
        length = Math.min(length, Math.min(replacement.length - offset, buffer.length - pos));

        // replace
        assembly ("memory-safe") {
            mcopy(add(add(buffer, 0x20), pos), add(add(replacement, 0x20), offset), length)
        }

        return buffer;
    }

    /**
     * @dev Concatenate an array of bytes into a single bytes object.
     *
     * For fixed bytes types, we recommend using the solidity built-in `bytes.concat` or (equivalent)
     * `abi.encodePacked`.
     *
     * NOTE: this could be done in assembly with a single loop that expands starting at the FMP, but that would be
     * significantly less readable. It might be worth benchmarking the savings of the full-assembly approach.
     */
    function concat(bytes[] memory buffers) internal pure returns (bytes memory) {
        uint256 length = 0;
        for (uint256 i = 0; i < buffers.length; ++i) {
            length += buffers[i].length;
        }

        bytes memory result = new bytes(length);

        uint256 offset = 0x20;
        for (uint256 i = 0; i < buffers.length; ++i) {
            bytes memory input = buffers[i];
            assembly ("memory-safe") {
                mcopy(add(result, offset), add(input, 0x20), mload(input))
            }
            unchecked {
                offset += input.length;
            }
        }

        return result;
    }

    /**
     * @dev Split each byte in `input` into two nibbles (4 bits each)
     *
     * Example: hex"01234567" → hex"0001020304050607"
     */
    function toNibbles(bytes memory input) internal pure returns (bytes memory output) {
        assembly ("memory-safe") {
            let length := mload(input)
            output := mload(0x40)
            mstore(0x40, add(add(output, 0x20), mul(length, 2)))
            mstore(output, mul(length, 2))
            for {
                let i := 0
            } lt(i, length) {
                i := add(i, 0x10)
            } {
                let chunk := shr(128, mload(add(add(input, 0x20), i)))
                chunk := and(
                    0x0000000000000000ffffffffffffffff0000000000000000ffffffffffffffff,
                    or(shl(64, chunk), chunk)
                )
                chunk := and(
                    0x00000000ffffffff00000000ffffffff00000000ffffffff00000000ffffffff,
                    or(shl(32, chunk), chunk)
                )
                chunk := and(
                    0x0000ffff0000ffff0000ffff0000ffff0000ffff0000ffff0000ffff0000ffff,
                    or(shl(16, chunk), chunk)
                )
                chunk := and(
                    0x00ff00ff00ff00ff00ff00ff00ff00ff00ff00ff00ff00ff00ff00ff00ff00ff,
                    or(shl(8, chunk), chunk)
                )
                chunk := and(
                    0x0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f,
                    or(shl(4, chunk), chunk)
                )
                mstore(add(add(output, 0x20), mul(i, 2)), chunk)
            }
        }
    }

    /**
     * @dev Returns true if the two byte buffers are equal.
     */
    function equal(bytes memory a, bytes memory b) internal pure returns (bool) {
        return a.length == b.length && keccak256(a) == keccak256(b);
    }

    /**
     * @dev Reverses the byte order of a bytes32 value, converting between little-endian and big-endian.
     * Inspired by https://graphics.stanford.edu/~seander/bithacks.html#ReverseParallel[Reverse Parallel]
     */
    function reverseBytes32(bytes32 value) internal pure returns (bytes32) {
        value = // swap bytes
            ((value >> 8) & 0x00FF00FF00FF00FF00FF00FF00FF00FF00FF00FF00FF00FF00FF00FF00FF00FF) |
            ((value & 0x00FF00FF00FF00FF00FF00FF00FF00FF00FF00FF00FF00FF00FF00FF00FF00FF) << 8);
        value = // swap 2-byte long pairs
            ((value >> 16) & 0x0000FFFF0000FFFF0000FFFF0000FFFF0000FFFF0000FFFF0000FFFF0000FFFF) |
            ((value & 0x0000FFFF0000FFFF0000FFFF0000FFFF0000FFFF0000FFFF0000FFFF0000FFFF) << 16);
        value = // swap 4-byte long pairs
            ((value >> 32) & 0x00000000FFFFFFFF00000000FFFFFFFF00000000FFFFFFFF00000000FFFFFFFF) |
            ((value & 0x00000000FFFFFFFF00000000FFFFFFFF00000000FFFFFFFF00000000FFFFFFFF) << 32);
        value = // swap 8-byte long pairs
            ((value >> 64) & 0x0000000000000000FFFFFFFFFFFFFFFF0000000000000000FFFFFFFFFFFFFFFF) |
            ((value & 0x0000000000000000FFFFFFFFFFFFFFFF0000000000000000FFFFFFFFFFFFFFFF) << 64);
        return (value >> 128) | (value << 128); // swap 16-byte long pairs
    }

    /// @dev Same as {reverseBytes32} but optimized for 128-bit values.
    function reverseBytes16(bytes16 value) internal pure returns (bytes16) {
        value = // swap bytes
            ((value & 0xFF00FF00FF00FF00FF00FF00FF00FF00) >> 8) |
            ((value & 0x00FF00FF00FF00FF00FF00FF00FF00FF) << 8);
        value = // swap 2-byte long pairs
            ((value & 0xFFFF0000FFFF0000FFFF0000FFFF0000) >> 16) |
            ((value & 0x0000FFFF0000FFFF0000FFFF0000FFFF) << 16);
        value = // swap 4-byte long pairs
            ((value & 0xFFFFFFFF00000000FFFFFFFF00000000) >> 32) |
            ((value & 0x00000000FFFFFFFF00000000FFFFFFFF) << 32);
        return (value >> 64) | (value << 64); // swap 8-byte long pairs
    }

    /// @dev Same as {reverseBytes32} but optimized for 64-bit values.
    function reverseBytes8(bytes8 value) internal pure returns (bytes8) {
        value = ((value & 0xFF00FF00FF00FF00) >> 8) | ((value & 0x00FF00FF00FF00FF) << 8); // swap bytes
        value = ((value & 0xFFFF0000FFFF0000) >> 16) | ((value & 0x0000FFFF0000FFFF) << 16); // swap 2-byte long pairs
        return (value >> 32) | (value << 32); // swap 4-byte long pairs
    }

    /// @dev Same as {reverseBytes32} but optimized for 32-bit values.
    function reverseBytes4(bytes4 value) internal pure returns (bytes4) {
        value = ((value & 0xFF00FF00) >> 8) | ((value & 0x00FF00FF) << 8); // swap bytes
        return (value >> 16) | (value << 16); // swap 2-byte long pairs
    }

    /// @dev Same as {reverseBytes32} but optimized for 16-bit values.
    function reverseBytes2(bytes2 value) internal pure returns (bytes2) {
        return (value >> 8) | (value << 8);
    }

    /**
     * @dev Counts the number of leading zero bits a bytes array. Returns `8 * buffer.length`
     * if the buffer is all zeros.
     */
    function clz(bytes memory buffer) internal pure returns (uint256) {
        for (uint256 i = 0; i < buffer.length; i += 0x20) {
            bytes32 chunk = _unsafeReadBytesOffset(buffer, i);
            if (chunk != bytes32(0)) {
                return Math.min(8 * i + Math.clz(uint256(chunk)), 8 * buffer.length);
            }
        }
        return 8 * buffer.length;
    }

    /**
     * @dev Reads a bytes32 from a bytes array without bounds checking.
     *
     * NOTE: making this function internal would mean it could be used with memory unsafe offset, and marking the
     * assembly block as such would prevent some optimizations.
     */
    function _unsafeReadBytesOffset(bytes memory buffer, uint256 offset) private pure returns (bytes32 value) {
        // This is not memory safe in the general case, but all calls to this private function are within bounds.
        assembly ("memory-safe") {
            value := mload(add(add(buffer, 0x20), offset))
        }
    }
}

// src/FixChannel.sol

/// @title FixChannel — on-chain evidence of when a sealed fix reached the fleet (change order 9.3)
/// @notice After a release is recalled, 2-of-3 roles publish a fix: the hash of an ML-KEM-1024 sealed envelope
///         (QoreSeal) that only the listed recipient machines can open, pointing at an APPROVED newer release.
///         Each machine that opened and installed it acknowledges with its ML-DSA-87 key and the manifest hash
///         it installed. This records recall time, publish time and per-machine install time as evidence.
contract FixChannel is PQAuth {
    bytes32 public constant PUBLISH_FIX_TYPEHASH = keccak256(
        "PublishFix(uint256 recalledReleaseId,uint256 fixedReleaseId,bytes32 envelopeHash,bytes32 recipientsHash,uint32 recipientCount,string vaultUri,uint8 role,uint256 nonce,uint256 deadline)"
    );
    bytes32 public constant ACK_FIX_TYPEHASH = keccak256(
        "AckFix(bytes32 machineId,bytes32 fixId,bytes32 installedManifestHash,uint256 nonce,uint256 deadline)"
    );

    struct Fix {
        uint256 recalledReleaseId;
        uint256 fixedReleaseId;
        bytes32 envelopeHash;
        bytes32 recipientsHash;
        uint32 recipientCount;
        string vaultUri;
        uint8 voteMask;
        uint64 publishedAt; // 0 until 2 roles signed
        uint32 acks;
    }

    ReleaseRegistry public immutable releases;
    FleetRegistry public immutable fleet;
    mapping(bytes32 => Fix) internal _fixes;
    mapping(bytes32 => mapping(bytes32 => uint64)) public ackedAt; // fixId => machineId => timestamp
    mapping(bytes32 => uint64[]) internal _ackDelays; // seconds from publish to ack
    bytes32[] public fixIds;
    /// QCAI audit #1 (LOW, fixStats unbounded loop): a fix names at most this many recipients, and no more acks than
    /// recipients are accepted, so the on-chain median sort in fixStats is bounded.
    uint32 public constant MAX_FIX_RECIPIENTS = 256;

    error InvalidRole();
    error RoleAlreadySigned(uint8 role);
    error NotRecalled();
    error FixedReleaseNotApproved();
    error AlreadyPublished();
    error UnknownFix();
    error NotPublished();
    error UnknownMachine();
    error MachineRevoked();
    error WrongManifest();
    error WrongDeviceClass();
    error AlreadyAcked();
    error InvalidRecipientCount();
    error AllRecipientsAcked();

    event FixVote(bytes32 indexed fixId, uint8 indexed role);
    event FixPublished(bytes32 indexed fixId, uint256 indexed recalledReleaseId, uint256 indexed fixedReleaseId, bytes32 envelopeHash, string vaultUri);
    event FixAcked(bytes32 indexed fixId, bytes32 indexed machineId, bytes32 installedManifestHash, uint64 delaySeconds);

    constructor(ReleaseRegistry releases_, FleetRegistry fleet_) {
        releases = releases_;
        fleet = fleet_;
    }

    function fixIdOf(uint256 recalledReleaseId, uint256 fixedReleaseId, bytes32 envelopeHash) public pure returns (bytes32) {
        return keccak256(abi.encode(recalledReleaseId, fixedReleaseId, envelopeHash));
    }

    function publishFix(
        uint256 recalledReleaseId,
        uint256 fixedReleaseId,
        bytes32 envelopeHash,
        bytes32 recipientsHash,
        uint32 recipientCount,
        string calldata vaultUri,
        uint8 role,
        bytes calldata pubkey,
        uint256 nonce,
        uint256 deadline,
        bytes calldata sig
    ) external returns (bytes32 fixId) {
        if (role > 2) revert InvalidRole();
        if (recipientCount == 0 || recipientCount > MAX_FIX_RECIPIENTS) revert InvalidRecipientCount();
        ReleaseRegistry.Release memory bad = releases.getRelease(recalledReleaseId);
        if (!bad.recalled) revert NotRecalled();
        ReleaseRegistry.Release memory good = releases.getRelease(fixedReleaseId);
        if (!releases.isApproved(good.deviceClass, good.version) || good.deviceClass != bad.deviceClass) revert FixedReleaseNotApproved();
        fixId = fixIdOf(recalledReleaseId, fixedReleaseId, envelopeHash);
        Fix storage f = _fixes[fixId];
        if (f.publishedAt != 0) revert AlreadyPublished();
        uint8 bit = uint8(1 << role);
        if (f.voteMask & bit != 0) revert RoleAlreadySigned(role);
        _checkDeadline(deadline);
        bytes32 keyHash = releases.roleKeyHash(role);
        _useNonce(keyHash, nonce);
        _verifyPQ(
            pubkey,
            keyHash,
            abi.encode(
                DOMAIN, block.chainid, address(this), PUBLISH_FIX_TYPEHASH,
                recalledReleaseId, fixedReleaseId, envelopeHash, recipientsHash, recipientCount, vaultUri, role, nonce, deadline
            ),
            sig
        );
        if (f.voteMask == 0) {
            f.recalledReleaseId = recalledReleaseId;
            f.fixedReleaseId = fixedReleaseId;
            f.envelopeHash = envelopeHash;
            f.recipientsHash = recipientsHash;
            f.recipientCount = recipientCount;
            f.vaultUri = vaultUri;
        }
        f.voteMask |= bit;
        emit FixVote(fixId, role);
        if (_popcount(f.voteMask) >= 2) {
            f.publishedAt = uint64(block.timestamp);
            fixIds.push(fixId);
            emit FixPublished(fixId, recalledReleaseId, fixedReleaseId, envelopeHash, vaultUri);
        }
    }

    /// @notice The machine confirms it opened the sealed fix and installed exactly the approved fixed release.
    function ackFix(
        bytes32 machineId,
        bytes32 fixId,
        bytes32 installedManifestHash,
        uint256 nonce,
        uint256 deadline,
        bytes calldata machinePubkey,
        bytes calldata sig
    ) external {
        Fix storage f = _fixes[fixId];
        if (f.voteMask == 0) revert UnknownFix();
        if (f.publishedAt == 0) revert NotPublished();
        FleetRegistry.Machine memory m = fleet.getMachine(machineId);
        if (!m.registered) revert UnknownMachine();
        if (m.revoked) revert MachineRevoked();
        ReleaseRegistry.Release memory good = releases.getRelease(f.fixedReleaseId);
        if (m.deviceClass != good.deviceClass) revert WrongDeviceClass();
        if (installedManifestHash != good.manifestHash) revert WrongManifest();
        if (ackedAt[fixId][machineId] != 0) revert AlreadyAcked();
        if (f.acks >= f.recipientCount) revert AllRecipientsAcked();
        _checkDeadline(deadline);
        _useNonce(m.machineKeyHash, nonce);
        _verifyPQ(
            machinePubkey,
            m.machineKeyHash,
            abi.encode(DOMAIN, block.chainid, address(this), ACK_FIX_TYPEHASH, machineId, fixId, installedManifestHash, nonce, deadline),
            sig
        );
        ackedAt[fixId][machineId] = uint64(block.timestamp);
        f.acks += 1;
        uint64 delay = uint64(block.timestamp) - f.publishedAt;
        _ackDelays[fixId].push(delay);
        emit FixAcked(fixId, machineId, installedManifestHash, delay);
    }

    function getFix(bytes32 fixId) external view returns (Fix memory) {
        return _fixes[fixId];
    }

    function fixCount() external view returns (uint256) {
        return fixIds.length;
    }

    /// @return recipients number of sealed recipients, acks acknowledgements so far,
    ///         recallToPublish seconds from recall to publication, medianAckDelay median seconds from publish to ack
    function fixStats(bytes32 fixId) external view returns (uint32 recipients, uint32 acks, uint64 recallToPublish, uint64 medianAckDelay) {
        Fix storage f = _fixes[fixId];
        if (f.publishedAt == 0) revert NotPublished();
        ReleaseRegistry.Release memory bad = releases.getRelease(f.recalledReleaseId);
        recipients = f.recipientCount;
        acks = f.acks;
        recallToPublish = f.publishedAt - bad.recalledAt;
        uint64[] memory d = _ackDelays[fixId];
        if (d.length > 0) {
            for (uint256 i = 1; i < d.length; i++) {
                uint64 v = d[i];
                uint256 j = i;
                while (j > 0 && d[j - 1] > v) {
                    d[j] = d[j - 1];
                    j--;
                }
                d[j] = v;
            }
            medianAckDelay = d[d.length / 2];
        }
    }

    function _popcount(uint8 m) internal pure returns (uint8 c) {
        while (m != 0) {
            c += m & 1;
            m >>= 1;
        }
    }
}

// src/HardwareKeyRegistry.sol

/// @title HardwareKeyRegistry — a machine's hardware-bound second key (change order 10.3)
/// @notice A machine binds a WebAuthn passkey (P-256 key held in the device's secure hardware) to its ML-DSA-87
///         identity. The binding — and any rebinding — needs the machine's own ML-DSA-87 signature, checked on-chain
///         with pqcVerify; a stolen classical key or a stolen passkey alone cannot change it. MachineWallet then
///         requires BOTH signatures (ML-DSA-87 + passkey) for every payment of such a machine.
contract HardwareKeyRegistry is PQAuth {
    bytes32 public constant BIND_HARDWARE_KEY_TYPEHASH =
        keccak256("BindHardwareKey(bytes32 machineId,bytes32 qx,bytes32 qy,uint256 nonce,uint256 deadline)");

    struct HardwareKey {
        bytes32 qx;
        bytes32 qy;
        uint64 boundAt;
    }

    FleetRegistry public immutable fleet;
    mapping(bytes32 => HardwareKey) internal _keys;

    error UnknownMachine();
    error MachineRevoked();
    error InvalidHardwareKey();

    event HardwareKeyBound(bytes32 indexed machineId, bytes32 qx, bytes32 qy);

    constructor(FleetRegistry fleet_) {
        fleet = fleet_;
    }

    function bindHardwareKey(
        bytes32 machineId,
        bytes32 qx,
        bytes32 qy,
        bytes calldata machinePubkey,
        uint256 nonce,
        uint256 deadline,
        bytes calldata sig
    ) external {
        FleetRegistry.Machine memory m = fleet.getMachine(machineId);
        if (!m.registered) revert UnknownMachine();
        if (m.revoked) revert MachineRevoked();
        if (qx == bytes32(0) && qy == bytes32(0)) revert InvalidHardwareKey();
        _checkDeadline(deadline);
        _useNonce(m.machineKeyHash, nonce);
        _verifyPQ(
            machinePubkey,
            m.machineKeyHash,
            abi.encode(DOMAIN, block.chainid, address(this), BIND_HARDWARE_KEY_TYPEHASH, machineId, qx, qy, nonce, deadline),
            sig
        );
        _keys[machineId] = HardwareKey(qx, qy, uint64(block.timestamp));
        emit HardwareKeyBound(machineId, qx, qy);
    }

    function hardwareKey(bytes32 machineId) external view returns (bool bound, bytes32 qx, bytes32 qy) {
        HardwareKey memory k = _keys[machineId];
        return (k.boundAt != 0, k.qx, k.qy);
    }
}

// lib/openzeppelin-contracts/utils/cryptography/P256.sol

// OpenZeppelin Contracts (last updated v5.3.0) (utils/cryptography/P256.sol)

/**
 * @dev Implementation of secp256r1 verification and recovery functions.
 *
 * The secp256r1 curve (also known as P256) is a NIST standard curve with wide support in modern devices
 * and cryptographic standards. Some notable examples include Apple's Secure Enclave and Android's Keystore
 * as well as authentication protocols like FIDO2.
 *
 * Based on the original https://github.com/itsobvioustech/aa-passkeys-wallet/blob/d3d423f28a4d8dfcb203c7fa0c47f42592a7378e/src/Secp256r1.sol[implementation of itsobvioustech] (GNU General Public License v3.0).
 * Heavily inspired in https://github.com/maxrobot/elliptic-solidity/blob/c4bb1b6e8ae89534d8db3a6b3a6b52219100520f/contracts/Secp256r1.sol[maxrobot] and
 * https://github.com/tdrerup/elliptic-curve-solidity/blob/59a9c25957d4d190eff53b6610731d81a077a15e/contracts/curves/EllipticCurve.sol[tdrerup] implementations.
 *
 * _Available since v5.1._
 */
library P256 {
    struct JPoint {
        uint256 x;
        uint256 y;
        uint256 z;
    }

    /// @dev Generator (x component)
    uint256 internal constant GX = 0x6B17D1F2E12C4247F8BCE6E563A440F277037D812DEB33A0F4A13945D898C296;
    /// @dev Generator (y component)
    uint256 internal constant GY = 0x4FE342E2FE1A7F9B8EE7EB4A7C0F9E162BCE33576B315ECECBB6406837BF51F5;
    /// @dev P (size of the field)
    uint256 internal constant P = 0xFFFFFFFF00000001000000000000000000000000FFFFFFFFFFFFFFFFFFFFFFFF;
    /// @dev N (order of G)
    uint256 internal constant N = 0xFFFFFFFF00000000FFFFFFFFFFFFFFFFBCE6FAADA7179E84F3B9CAC2FC632551;
    /// @dev A parameter of the weierstrass equation
    uint256 internal constant A = 0xFFFFFFFF00000001000000000000000000000000FFFFFFFFFFFFFFFFFFFFFFFC;
    /// @dev B parameter of the weierstrass equation
    uint256 internal constant B = 0x5AC635D8AA3A93E7B3EBBD55769886BC651D06B0CC53B0F63BCE3C3E27D2604B;

    /// @dev (P + 1) / 4. Useful to compute sqrt
    uint256 private constant P1DIV4 = 0x3fffffffc0000000400000000000000000000000400000000000000000000000;

    /// @dev N/2 for excluding higher order `s` values
    uint256 private constant HALF_N = 0x7fffffff800000007fffffffffffffffde737d56d38bcf4279dce5617e3192a8;

    /**
     * @dev Verifies a secp256r1 signature using the RIP-7212 precompile and falls back to the Solidity implementation
     * if the precompile is not available. This version should work on all chains, but requires the deployment of more
     * bytecode.
     *
     * @param h - hashed message
     * @param r - signature half R
     * @param s - signature half S
     * @param qx - public key coordinate X
     * @param qy - public key coordinate Y
     *
     * IMPORTANT: This function disallows signatures where the `s` value is above `N/2` to prevent malleability.
     * To flip the `s` value, compute `s = N - s`.
     */
    function verify(bytes32 h, bytes32 r, bytes32 s, bytes32 qx, bytes32 qy) internal view returns (bool) {
        (bool valid, bool supported) = _tryVerifyNative(h, r, s, qx, qy);
        return supported ? valid : verifySolidity(h, r, s, qx, qy);
    }

    /**
     * @dev Same as {verify}, but it will revert if the required precompile is not available.
     *
     * Make sure any logic (code or precompile) deployed at that address is the expected one,
     * otherwise the returned value may be misinterpreted as a positive boolean.
     */
    function verifyNative(bytes32 h, bytes32 r, bytes32 s, bytes32 qx, bytes32 qy) internal view returns (bool) {
        (bool valid, bool supported) = _tryVerifyNative(h, r, s, qx, qy);
        if (supported) {
            return valid;
        } else {
            revert Errors.MissingPrecompile(address(0x100));
        }
    }

    /**
     * @dev Same as {verify}, but it will return false if the required precompile is not available.
     */
    function _tryVerifyNative(
        bytes32 h,
        bytes32 r,
        bytes32 s,
        bytes32 qx,
        bytes32 qy
    ) private view returns (bool valid, bool supported) {
        if (!_isProperSignature(r, s) || !isValidPublicKey(qx, qy)) {
            return (false, true); // signature is invalid, and its not because the precompile is missing
        } else if (_rip7212(h, r, s, qx, qy)) {
            return (true, true); // precompile is present, signature is valid
        } else if (
            // Given precompiles have no bytecode (i.e. `address(0x100).code.length == 0`), we use
            // a valid signature with small `r` and `s` values to check if the precompile is present. Taken from
            // https://github.com/C2SP/wycheproof/blob/4672ff74d68766e7785c2cac4c597effccef2c5c/testvectors/ecdsa_secp256r1_sha256_p1363_test.json#L1173-L1204
            _rip7212(
                0xbb5a52f42f9c9261ed4361f59422a1e30036e7c32b270c8807a419feca605023, // sha256("123400")
                0x0000000000000000000000000000000000000000000000000000000000000005,
                0x0000000000000000000000000000000000000000000000000000000000000001,
                0xa71af64de5126a4a4e02b7922d66ce9415ce88a4c9d25514d91082c8725ac957,
                0x5d47723c8fbe580bb369fec9c2665d8e30a435b9932645482e7c9f11e872296b
            )
        ) {
            return (false, true); // precompile is present, signature is invalid
        } else {
            return (false, false); // precompile is absent
        }
    }

    /**
     * @dev Low level helper for {_tryVerifyNative}. Calls the precompile and checks if there is a return value.
     */
    function _rip7212(bytes32 h, bytes32 r, bytes32 s, bytes32 qx, bytes32 qy) private view returns (bool isValid) {
        assembly ("memory-safe") {
            // Use the free memory pointer without updating it at the end of the function
            let ptr := mload(0x40)
            mstore(ptr, h)
            mstore(add(ptr, 0x20), r)
            mstore(add(ptr, 0x40), s)
            mstore(add(ptr, 0x60), qx)
            mstore(add(ptr, 0x80), qy)
            // RIP-7212 precompiles return empty bytes when an invalid signature is passed, making it impossible
            // to distinguish the presence of the precompile. Custom precompile implementations may decide to
            // return `bytes32(0)` (i.e. false) without developers noticing, so we decide to evaluate the return value
            // without expanding memory using scratch space.
            mstore(0x00, 0) // zero out scratch space in case the precompile doesn't return anything
            if iszero(staticcall(gas(), 0x100, ptr, 0xa0, 0x00, 0x20)) {
                invalid()
            }
            isValid := mload(0x00)
        }
    }

    /**
     * @dev Same as {verify}, but only the Solidity implementation is used.
     */
    function verifySolidity(bytes32 h, bytes32 r, bytes32 s, bytes32 qx, bytes32 qy) internal view returns (bool) {
        if (!_isProperSignature(r, s) || !isValidPublicKey(qx, qy)) {
            return false;
        }

        JPoint[16] memory points = _preComputeJacobianPoints(uint256(qx), uint256(qy));
        uint256 w = Math.invModPrime(uint256(s), N);
        uint256 u1 = mulmod(uint256(h), w, N);
        uint256 u2 = mulmod(uint256(r), w, N);
        (uint256 x, ) = _jMultShamir(points, u1, u2);
        return ((x % N) == uint256(r));
    }

    /**
     * @dev Public key recovery
     *
     * @param h - hashed message
     * @param v - signature recovery param
     * @param r - signature half R
     * @param s - signature half S
     *
     * IMPORTANT: This function disallows signatures where the `s` value is above `N/2` to prevent malleability.
     * To flip the `s` value, compute `s = N - s` and `v = 1 - v` if (`v = 0 | 1`).
     */
    function recovery(bytes32 h, uint8 v, bytes32 r, bytes32 s) internal view returns (bytes32 x, bytes32 y) {
        if (!_isProperSignature(r, s) || v > 1) {
            return (0, 0);
        }

        uint256 p = P; // cache P on the stack
        uint256 rx = uint256(r);
        uint256 ry2 = addmod(mulmod(addmod(mulmod(rx, rx, p), A, p), rx, p), B, p); // weierstrass equation y² = x³ + a.x + b
        uint256 ry = Math.modExp(ry2, P1DIV4, p); // This formula for sqrt work because P ≡ 3 (mod 4)
        if (mulmod(ry, ry, p) != ry2) return (0, 0); // Sanity check
        if (ry % 2 != v) ry = p - ry;

        JPoint[16] memory points = _preComputeJacobianPoints(rx, ry);
        uint256 w = Math.invModPrime(uint256(r), N);
        uint256 u1 = mulmod(N - (uint256(h) % N), w, N);
        uint256 u2 = mulmod(uint256(s), w, N);
        (uint256 xU, uint256 yU) = _jMultShamir(points, u1, u2);
        return (bytes32(xU), bytes32(yU));
    }

    /**
     * @dev Checks if (x, y) are valid coordinates of a point on the curve.
     * In particular this function checks that x < P and y < P.
     */
    function isValidPublicKey(bytes32 x, bytes32 y) internal pure returns (bool result) {
        assembly ("memory-safe") {
            let p := P
            let lhs := mulmod(y, y, p) // y^2
            let rhs := addmod(mulmod(addmod(mulmod(x, x, p), A, p), x, p), B, p) // ((x^2 + a) * x) + b = x^3 + ax + b
            result := and(and(lt(x, p), lt(y, p)), eq(lhs, rhs)) // Should conform with the Weierstrass equation
        }
    }

    /**
     * @dev Checks if (r, s) is a proper signature.
     * In particular, this checks that `s` is in the "lower-range", making the signature non-malleable.
     */
    function _isProperSignature(bytes32 r, bytes32 s) private pure returns (bool) {
        return uint256(r) > 0 && uint256(r) < N && uint256(s) > 0 && uint256(s) <= HALF_N;
    }

    /**
     * @dev Reduce from jacobian to affine coordinates
     * @param jx - jacobian coordinate x
     * @param jy - jacobian coordinate y
     * @param jz - jacobian coordinate z
     * @return ax - affine coordinate x
     * @return ay - affine coordinate y
     */
    function _affineFromJacobian(uint256 jx, uint256 jy, uint256 jz) private view returns (uint256 ax, uint256 ay) {
        if (jz == 0) return (0, 0);
        uint256 p = P; // cache P on the stack
        uint256 zinv = Math.invModPrime(jz, p);
        assembly ("memory-safe") {
            let zzinv := mulmod(zinv, zinv, p)
            ax := mulmod(jx, zzinv, p)
            ay := mulmod(jy, mulmod(zzinv, zinv, p), p)
        }
    }

    /**
     * @dev Point addition on the jacobian coordinates
     * Reference: https://www.hyperelliptic.org/EFD/g1p/auto-shortw-jacobian.html#addition-add-1998-cmo-2
     *
     * Note that:
     *
     * - `addition-add-1998-cmo-2` doesn't support identical input points. This version is modified to use
     * the `h` and `r` values computed by `addition-add-1998-cmo-2` to detect identical inputs, and fallback to
     * `doubling-dbl-1998-cmo-2` if needed.
     * - if one of the points is at infinity (i.e. `z=0`), the result is undefined.
     */
    function _jAdd(
        JPoint memory p1,
        uint256 x2,
        uint256 y2,
        uint256 z2
    ) private pure returns (uint256 rx, uint256 ry, uint256 rz) {
        assembly ("memory-safe") {
            let p := P
            let z1 := mload(add(p1, 0x40))
            let zz1 := mulmod(z1, z1, p) // zz1 = z1²
            let s1 := mulmod(mload(add(p1, 0x20)), mulmod(mulmod(z2, z2, p), z2, p), p) // s1 = y1*z2³
            let r := addmod(mulmod(y2, mulmod(zz1, z1, p), p), sub(p, s1), p) // r = s2-s1 = y2*z1³-s1 = y2*z1³-y1*z2³
            let u1 := mulmod(mload(p1), mulmod(z2, z2, p), p) // u1 = x1*z2²
            let h := addmod(mulmod(x2, zz1, p), sub(p, u1), p) // h = u2-u1 = x2*z1²-u1 = x2*z1²-x1*z2²

            // detect edge cases where inputs are identical
            switch and(iszero(r), iszero(h))
            // case 0: points are different
            case 0 {
                let hh := mulmod(h, h, p) // h²

                // x' = r²-h³-2*u1*h²
                rx := addmod(
                    addmod(mulmod(r, r, p), sub(p, mulmod(h, hh, p)), p),
                    sub(p, mulmod(2, mulmod(u1, hh, p), p)),
                    p
                )
                // y' = r*(u1*h²-x')-s1*h³
                ry := addmod(
                    mulmod(r, addmod(mulmod(u1, hh, p), sub(p, rx), p), p),
                    sub(p, mulmod(s1, mulmod(h, hh, p), p)),
                    p
                )
                // z' = h*z1*z2
                rz := mulmod(h, mulmod(z1, z2, p), p)
            }
            // case 1: points are equal
            case 1 {
                let x := x2
                let y := y2
                let z := z2
                let yy := mulmod(y, y, p)
                let zz := mulmod(z, z, p)
                let m := addmod(mulmod(3, mulmod(x, x, p), p), mulmod(A, mulmod(zz, zz, p), p), p) // m = 3*x²+a*z⁴
                let s := mulmod(4, mulmod(x, yy, p), p) // s = 4*x*y²

                // x' = t = m²-2*s
                rx := addmod(mulmod(m, m, p), sub(p, mulmod(2, s, p)), p)

                // y' = m*(s-t)-8*y⁴ = m*(s-x')-8*y⁴
                // cut the computation to avoid stack too deep
                let rytmp1 := sub(p, mulmod(8, mulmod(yy, yy, p), p)) // -8*y⁴
                let rytmp2 := addmod(s, sub(p, rx), p) // s-x'
                ry := addmod(mulmod(m, rytmp2, p), rytmp1, p) // m*(s-x')-8*y⁴

                // z' = 2*y*z
                rz := mulmod(2, mulmod(y, z, p), p)
            }
        }
    }

    /**
     * @dev Point doubling on the jacobian coordinates
     * Reference: https://www.hyperelliptic.org/EFD/g1p/auto-shortw-jacobian.html#doubling-dbl-1998-cmo-2
     */
    function _jDouble(uint256 x, uint256 y, uint256 z) private pure returns (uint256 rx, uint256 ry, uint256 rz) {
        assembly ("memory-safe") {
            let p := P
            let yy := mulmod(y, y, p)
            let zz := mulmod(z, z, p)
            let m := addmod(mulmod(3, mulmod(x, x, p), p), mulmod(A, mulmod(zz, zz, p), p), p) // m = 3*x²+a*z⁴
            let s := mulmod(4, mulmod(x, yy, p), p) // s = 4*x*y²

            // x' = t = m²-2*s
            rx := addmod(mulmod(m, m, p), sub(p, mulmod(2, s, p)), p)
            // y' = m*(s-t)-8*y⁴ = m*(s-x')-8*y⁴
            ry := addmod(mulmod(m, addmod(s, sub(p, rx), p), p), sub(p, mulmod(8, mulmod(yy, yy, p), p)), p)
            // z' = 2*y*z
            rz := mulmod(2, mulmod(y, z, p), p)
        }
    }

    /**
     * @dev Compute G·u1 + P·u2 using the precomputed points for G and P (see {_preComputeJacobianPoints}).
     *
     * Uses Strauss Shamir trick for EC multiplication
     * https://stackoverflow.com/questions/50993471/ec-scalar-multiplication-with-strauss-shamir-method
     *
     * We optimize this for 2 bits at a time rather than a single bit. The individual points for a single pass are
     * precomputed. Overall this reduces the number of additions while keeping the same number of
     * doublings
     */
    function _jMultShamir(
        JPoint[16] memory points,
        uint256 u1,
        uint256 u2
    ) private view returns (uint256 rx, uint256 ry) {
        uint256 x = 0;
        uint256 y = 0;
        uint256 z = 0;
        unchecked {
            for (uint256 i = 0; i < 128; ++i) {
                if (z > 0) {
                    (x, y, z) = _jDouble(x, y, z);
                    (x, y, z) = _jDouble(x, y, z);
                }
                // Read 2 bits of u1, and 2 bits of u2. Combining the two gives the lookup index in the table.
                uint256 pos = ((u1 >> 252) & 0xc) | ((u2 >> 254) & 0x3);
                // Points that have z = 0 are points at infinity. They are the additive 0 of the group
                // - if the lookup point is a 0, we can skip it
                // - otherwise:
                //   - if the current point (x, y, z) is 0, we use the lookup point as our new value (0+P=P)
                //   - if the current point (x, y, z) is not 0, both points are valid and we can use `_jAdd`
                if (points[pos].z != 0) {
                    if (z == 0) {
                        (x, y, z) = (points[pos].x, points[pos].y, points[pos].z);
                    } else {
                        (x, y, z) = _jAdd(points[pos], x, y, z);
                    }
                }
                u1 <<= 2;
                u2 <<= 2;
            }
        }
        return _affineFromJacobian(x, y, z);
    }

    /**
     * @dev Precompute a matrice of useful jacobian points associated with a given P. This can be seen as a 4x4 matrix
     * that contains combination of P and G (generator) up to 3 times each. See the table below:
     *
     * ┌────┬─────────────────────┐
     * │  i │  0    1     2     3 │
     * ├────┼─────────────────────┤
     * │  0 │  0    p    2p    3p │
     * │  4 │  g  g+p  g+2p  g+3p │
     * │  8 │ 2g 2g+p 2g+2p 2g+3p │
     * │ 12 │ 3g 3g+p 3g+2p 3g+3p │
     * └────┴─────────────────────┘
     *
     * Note that `_jAdd` (and thus `_jAddPoint`) does not handle the case where one of the inputs is a point at
     * infinity (z = 0). However, we know that since `N ≡ 1 mod 2` and `N ≡ 1 mod 3`, there is no point P such that
     * 2P = 0 or 3P = 0. This guarantees that g, 2g, 3g, p, 2p, 3p are all non-zero, and that all `_jAddPoint` calls
     * have valid inputs.
     */
    function _preComputeJacobianPoints(uint256 px, uint256 py) private pure returns (JPoint[16] memory points) {
        points[0x00] = JPoint(0, 0, 0); // 0,0
        points[0x01] = JPoint(px, py, 1); // 1,0 (p)
        points[0x04] = JPoint(GX, GY, 1); // 0,1 (g)
        points[0x02] = _jDoublePoint(points[0x01]); // 2,0 (2p)
        points[0x08] = _jDoublePoint(points[0x04]); // 0,2 (2g)
        points[0x03] = _jAddPoint(points[0x01], points[0x02]); // 3,0 (p+2p = 3p)
        points[0x05] = _jAddPoint(points[0x01], points[0x04]); // 1,1 (p+g)
        points[0x06] = _jAddPoint(points[0x02], points[0x04]); // 2,1 (2p+g)
        points[0x07] = _jAddPoint(points[0x03], points[0x04]); // 3,1 (3p+g)
        points[0x09] = _jAddPoint(points[0x01], points[0x08]); // 1,2 (p+2g)
        points[0x0a] = _jAddPoint(points[0x02], points[0x08]); // 2,2 (2p+2g)
        points[0x0b] = _jAddPoint(points[0x03], points[0x08]); // 3,2 (3p+2g)
        points[0x0c] = _jAddPoint(points[0x04], points[0x08]); // 0,3 (g+2g = 3g)
        points[0x0d] = _jAddPoint(points[0x01], points[0x0c]); // 1,3 (p+3g)
        points[0x0e] = _jAddPoint(points[0x02], points[0x0c]); // 2,3 (2p+3g)
        points[0x0f] = _jAddPoint(points[0x03], points[0x0c]); // 3,3 (3p+3g)
    }

    function _jAddPoint(JPoint memory p1, JPoint memory p2) private pure returns (JPoint memory) {
        (uint256 x, uint256 y, uint256 z) = _jAdd(p1, p2.x, p2.y, p2.z);
        return JPoint(x, y, z);
    }

    function _jDoublePoint(JPoint memory p) private pure returns (JPoint memory) {
        (uint256 x, uint256 y, uint256 z) = _jDouble(p.x, p.y, p.z);
        return JPoint(x, y, z);
    }
}

// src/RollupTrustCourt.sol

interface IERC20Min {
    function transfer(address to, uint256 amount) external returns (bool);
    function transferFrom(address from, address to, uint256 amount) external returns (bool);
}

/// @title RollupTrustCourt — slashing for bront-1 batches that include a rule-breaking payment (change order 11.4)
/// @notice qledger-v1 (the x/rdk execution model) does not know BRONT's trust rules, so its own fraud proofs cannot
///         punish a batch that is arithmetically correct but includes a payment BRONT forbids. This court can:
///         1. a batch submitter registers an ML-DSA-87 key (proof of possession) and posts a bond (fUSD);
///         2. for every bront-1 batch it signs a commitment: the Merkle root of the PAYs it included, each leaf naming
///            the payer's and the provider's release at the batch time, plus the batch time and the x/rdk anchor ref;
///         3. anyone proves (Merkle proof against that signed root) that an included PAY broke a rule the chain can
///            check: the payer's or the provider's release was recalled (severity 2, stop payments) BEFORE the batch;
///         4. the submitter's whole bond is slashed: half to the challenger, half to the victim payee (the fleet operator).
///         Honest limits: the court checks the submitter's own signed statement (which release each machine was on);
///         that the commitment matches the anchored x/rdk batch is checked off-chain by the watchtower. Revocation has
///         no on-chain timestamp, so only the recall rule is enforceable here.
contract RollupTrustCourt is PQAuth {
    bytes32 public constant REGISTER_SUBMITTER_TYPEHASH = keccak256("RegisterSubmitter(bytes32 submitterKeyHash)");
    bytes32 public constant COMMIT_BATCH_TYPEHASH = keccak256(
        "CommitBatch(bytes32 submitterKeyHash,uint256 batchIndex,bytes32 payRoot,uint64 batchTime,bytes32 anchorRef,uint256 nonce,uint256 deadline)"
    );
    bytes32 public constant PAY_LEAF_TYPEHASH = keccak256(
        "PayLeaf(uint256 batchIndex,bytes32 payerId,bytes32 providerId,uint256 payerReleaseId,uint256 providerReleaseId,uint256 amount,uint256 payIndex)"
    );

    uint8 public constant RULE_PAYER_RECALLED = 1;
    uint8 public constant RULE_PROVIDER_RECALLED = 2;

    struct Commitment {
        bytes32 payRoot;
        uint64 batchTime;
        bytes32 anchorRef;
        uint64 committedAt;
    }

    struct PayLeaf {
        uint256 batchIndex;
        bytes32 payerId;
        bytes32 providerId;
        uint256 payerReleaseId;
        uint256 providerReleaseId;
        uint256 amount;
        uint256 payIndex;
    }

    ReleaseRegistry public immutable releases;
    IERC20Min public immutable bondToken;
    uint256 public immutable minBond;
    address public immutable victimPayee;

    mapping(bytes32 => bool) public submitterRegistered; // ML-DSA-87 key hash => registered
    mapping(bytes32 => uint256) public bond; // submitter key hash => bond
    mapping(bytes32 => mapping(uint256 => Commitment)) internal _commits; // submitter => batchIndex => commitment
    mapping(bytes32 => bool) public leafSlashed; // keccak(submitter, leafHash) => slashed

    error AlreadyRegistered();
    error UnknownSubmitter();
    error BondTooLow();
    error AlreadyCommitted();
    error FutureBatch();
    error UnknownBatch();
    error InvalidProof();
    error RuleNotBroken(uint8 rule);
    error InvalidRule();
    error AlreadySlashed();
    error TransferFailed();
    error NothingToSlash();

    event SubmitterRegistered(bytes32 indexed submitterKeyHash);
    event BondPosted(bytes32 indexed submitterKeyHash, address from, uint256 amount, uint256 total);
    event BatchCommitted(bytes32 indexed submitterKeyHash, uint256 indexed batchIndex, bytes32 payRoot, uint64 batchTime, bytes32 anchorRef);
    event Slashed(
        bytes32 indexed submitterKeyHash, uint256 indexed batchIndex, bytes32 leafHash, uint8 rule,
        address challenger, uint256 toChallenger, uint256 toVictim
    );

    constructor(ReleaseRegistry releases_, IERC20Min bondToken_, uint256 minBond_, address victimPayee_) {
        releases = releases_;
        bondToken = bondToken_;
        minBond = minBond_;
        victimPayee = victimPayee_;
    }

    /// @notice A batch submitter proves possession of its ML-DSA-87 key.
    function registerSubmitter(bytes calldata pubkey, bytes calldata popSig) external {
        bytes32 kh = keccak256(pubkey);
        if (submitterRegistered[kh]) revert AlreadyRegistered();
        _verifyPQ(pubkey, kh, abi.encode(DOMAIN, block.chainid, address(this), REGISTER_SUBMITTER_TYPEHASH, kh), popSig);
        submitterRegistered[kh] = true;
        emit SubmitterRegistered(kh);
    }

    /// @notice Anyone may top up a registered submitter's bond (bondToken, pulled with transferFrom).
    function postBond(bytes32 submitterKeyHash, uint256 amount) external {
        if (!submitterRegistered[submitterKeyHash]) revert UnknownSubmitter();
        if (!bondToken.transferFrom(msg.sender, address(this), amount)) revert TransferFailed();
        bond[submitterKeyHash] += amount;
        emit BondPosted(submitterKeyHash, msg.sender, amount, bond[submitterKeyHash]);
    }

    /// @notice The submitter's ML-DSA-87-signed statement of which PAYs a bront-1 batch included.
    function commitBatch(
        uint256 batchIndex,
        bytes32 payRoot,
        uint64 batchTime,
        bytes32 anchorRef,
        bytes calldata submitterPubkey,
        uint256 nonce,
        uint256 deadline,
        bytes calldata sig
    ) external {
        bytes32 kh = keccak256(submitterPubkey);
        if (!submitterRegistered[kh]) revert UnknownSubmitter();
        if (bond[kh] < minBond) revert BondTooLow();
        if (_commits[kh][batchIndex].committedAt != 0) revert AlreadyCommitted();
        if (batchTime > block.timestamp) revert FutureBatch();
        _checkDeadline(deadline);
        _useNonce(kh, nonce);
        _verifyPQ(
            submitterPubkey,
            kh,
            abi.encode(DOMAIN, block.chainid, address(this), COMMIT_BATCH_TYPEHASH, kh, batchIndex, payRoot, batchTime, anchorRef, nonce, deadline),
            sig
        );
        _commits[kh][batchIndex] = Commitment(payRoot, batchTime, anchorRef, uint64(block.timestamp));
        emit BatchCommitted(kh, batchIndex, payRoot, batchTime, anchorRef);
    }

    function leafHash(PayLeaf calldata l) public pure returns (bytes32) {
        return keccak256(
            abi.encode(PAY_LEAF_TYPEHASH, l.batchIndex, l.payerId, l.providerId, l.payerReleaseId, l.providerReleaseId, l.amount, l.payIndex)
        );
    }

    /// @notice Prove that a committed batch included a PAY that broke `rule`; slashes the submitter's whole bond.
    function challenge(bytes32 submitterKeyHash, PayLeaf calldata leaf, bytes32[] calldata proof, uint8 rule) external {
        Commitment memory c = _commits[submitterKeyHash][leaf.batchIndex];
        if (c.committedAt == 0) revert UnknownBatch();
        bytes32 lh = leafHash(leaf);
        if (!MerkleProof.verifyCalldata(proof, c.payRoot, lh)) revert InvalidProof();
        bytes32 slot = keccak256(abi.encode(submitterKeyHash, lh));
        if (leafSlashed[slot]) revert AlreadySlashed();

        uint256 releaseId;
        if (rule == RULE_PAYER_RECALLED) releaseId = leaf.payerReleaseId;
        else if (rule == RULE_PROVIDER_RECALLED) releaseId = leaf.providerReleaseId;
        else revert InvalidRule();
        if (!releases.isBlockedByRecall(releaseId) || releases.getRelease(releaseId).recalledAt > c.batchTime) {
            revert RuleNotBroken(rule);
        }

        leafSlashed[slot] = true;
        uint256 b = bond[submitterKeyHash];
        if (b == 0) revert NothingToSlash();
        bond[submitterKeyHash] = 0;
        uint256 toChallenger = b / 2;
        uint256 toVictim = b - toChallenger;
        if (toChallenger > 0 && !bondToken.transfer(msg.sender, toChallenger)) revert TransferFailed();
        if (toVictim > 0 && !bondToken.transfer(victimPayee, toVictim)) revert TransferFailed();
        emit Slashed(submitterKeyHash, leaf.batchIndex, lh, rule, msg.sender, toChallenger, toVictim);
    }

    function getCommitment(bytes32 submitterKeyHash, uint256 batchIndex) external view returns (Commitment memory) {
        return _commits[submitterKeyHash][batchIndex];
    }
}

// lib/openzeppelin-contracts/utils/Strings.sol

// OpenZeppelin Contracts (last updated v5.6.0) (utils/Strings.sol)

/**
 * @dev String operations.
 */
library Strings {
    using SafeCast for *;

    bytes16 private constant HEX_DIGITS = "0123456789abcdef";
    uint8 private constant ADDRESS_LENGTH = 20;
    uint256 private constant SPECIAL_CHARS_LOOKUP =
        0xffffffff | // first 32 bits corresponding to the control characters (U+0000 to U+001F)
            (1 << 0x22) | // double quote
            (1 << 0x5c); // backslash

    /**
     * @dev The `value` string doesn't fit in the specified `length`.
     */
    error StringsInsufficientHexLength(uint256 value, uint256 length);

    /**
     * @dev The string being parsed contains characters that are not in scope of the given base.
     */
    error StringsInvalidChar();

    /**
     * @dev The string being parsed is not a properly formatted address.
     */
    error StringsInvalidAddressFormat();

    /**
     * @dev Converts a `uint256` to its ASCII `string` decimal representation.
     */
    function toString(uint256 value) internal pure returns (string memory) {
        unchecked {
            uint256 length = Math.log10(value) + 1;
            string memory buffer = new string(length);
            uint256 ptr;
            assembly ("memory-safe") {
                ptr := add(add(buffer, 0x20), length)
            }
            while (true) {
                ptr--;
                assembly ("memory-safe") {
                    mstore8(ptr, byte(mod(value, 10), HEX_DIGITS))
                }
                value /= 10;
                if (value == 0) break;
            }
            return buffer;
        }
    }

    /**
     * @dev Converts a `int256` to its ASCII `string` decimal representation.
     */
    function toStringSigned(int256 value) internal pure returns (string memory) {
        return string.concat(value < 0 ? "-" : "", toString(SignedMath.abs(value)));
    }

    /**
     * @dev Converts a `uint256` to its ASCII `string` hexadecimal representation.
     */
    function toHexString(uint256 value) internal pure returns (string memory) {
        unchecked {
            return toHexString(value, Math.log256(value) + 1);
        }
    }

    /**
     * @dev Converts a `uint256` to its ASCII `string` hexadecimal representation with fixed length.
     */
    function toHexString(uint256 value, uint256 length) internal pure returns (string memory) {
        uint256 localValue = value;
        bytes memory buffer = new bytes(2 * length + 2);
        buffer[0] = "0";
        buffer[1] = "x";
        for (uint256 i = 2 * length + 1; i > 1; --i) {
            buffer[i] = HEX_DIGITS[localValue & 0xf];
            localValue >>= 4;
        }
        if (localValue != 0) {
            revert StringsInsufficientHexLength(value, length);
        }
        return string(buffer);
    }

    /**
     * @dev Converts an `address` with fixed length of 20 bytes to its not checksummed ASCII `string` hexadecimal
     * representation.
     */
    function toHexString(address addr) internal pure returns (string memory) {
        return toHexString(uint256(uint160(addr)), ADDRESS_LENGTH);
    }

    /**
     * @dev Converts an `address` with fixed length of 20 bytes to its checksummed ASCII `string` hexadecimal
     * representation, according to EIP-55.
     */
    function toChecksumHexString(address addr) internal pure returns (string memory) {
        bytes memory buffer = bytes(toHexString(addr));

        // hash the hex part of buffer (skip length + 2 bytes, length 40)
        uint256 hashValue;
        assembly ("memory-safe") {
            hashValue := shr(96, keccak256(add(buffer, 0x22), 40))
        }

        for (uint256 i = 41; i > 1; --i) {
            // possible values for buffer[i] are 48 (0) to 57 (9) and 97 (a) to 102 (f)
            if (hashValue & 0xf > 7 && uint8(buffer[i]) > 96) {
                // case shift by xoring with 0x20
                buffer[i] ^= 0x20;
            }
            hashValue >>= 4;
        }
        return string(buffer);
    }

    /**
     * @dev Converts a `bytes` buffer to its ASCII `string` hexadecimal representation.
     */
    function toHexString(bytes memory input) internal pure returns (string memory) {
        unchecked {
            bytes memory buffer = new bytes(2 * input.length + 2);
            buffer[0] = "0";
            buffer[1] = "x";
            for (uint256 i = 0; i < input.length; ++i) {
                uint8 v = uint8(input[i]);
                buffer[2 * i + 2] = HEX_DIGITS[v >> 4];
                buffer[2 * i + 3] = HEX_DIGITS[v & 0xf];
            }
            return string(buffer);
        }
    }

    /**
     * @dev Returns true if the two strings are equal.
     */
    function equal(string memory a, string memory b) internal pure returns (bool) {
        return Bytes.equal(bytes(a), bytes(b));
    }

    /**
     * @dev Parse a decimal string and returns the value as a `uint256`.
     *
     * Requirements:
     * - The string must be formatted as `[0-9]*`
     * - The result must fit into an `uint256` type
     */
    function parseUint(string memory input) internal pure returns (uint256) {
        return parseUint(input, 0, bytes(input).length);
    }

    /**
     * @dev Variant of {parseUint-string} that parses a substring of `input` located between position `begin` (included) and
     * `end` (excluded).
     *
     * Requirements:
     * - The substring must be formatted as `[0-9]*`
     * - The result must fit into an `uint256` type
     */
    function parseUint(string memory input, uint256 begin, uint256 end) internal pure returns (uint256) {
        (bool success, uint256 value) = tryParseUint(input, begin, end);
        if (!success) revert StringsInvalidChar();
        return value;
    }

    /**
     * @dev Variant of {parseUint-string} that returns false if the parsing fails because of an invalid character.
     *
     * NOTE: This function will revert if the result does not fit in a `uint256`.
     */
    function tryParseUint(string memory input) internal pure returns (bool success, uint256 value) {
        return _tryParseUintUncheckedBounds(input, 0, bytes(input).length);
    }

    /**
     * @dev Variant of {parseUint-string-uint256-uint256} that returns false if the parsing fails because of an invalid
     * character.
     *
     * NOTE: This function will revert if the result does not fit in a `uint256`.
     */
    function tryParseUint(
        string memory input,
        uint256 begin,
        uint256 end
    ) internal pure returns (bool success, uint256 value) {
        if (end > bytes(input).length || begin > end) return (false, 0);
        return _tryParseUintUncheckedBounds(input, begin, end);
    }

    /**
     * @dev Implementation of {tryParseUint-string-uint256-uint256} that does not check bounds. Caller should make sure that
     * `begin <= end <= input.length`. Other inputs would result in undefined behavior.
     */
    function _tryParseUintUncheckedBounds(
        string memory input,
        uint256 begin,
        uint256 end
    ) private pure returns (bool success, uint256 value) {
        bytes memory buffer = bytes(input);

        uint256 result = 0;
        for (uint256 i = begin; i < end; ++i) {
            uint8 chr = _tryParseChr(bytes1(_unsafeReadBytesOffset(buffer, i)));
            if (chr > 9) return (false, 0);
            result *= 10;
            result += chr;
        }
        return (true, result);
    }

    /**
     * @dev Parse a decimal string and returns the value as a `int256`.
     *
     * Requirements:
     * - The string must be formatted as `[-+]?[0-9]*`
     * - The result must fit in an `int256` type.
     */
    function parseInt(string memory input) internal pure returns (int256) {
        return parseInt(input, 0, bytes(input).length);
    }

    /**
     * @dev Variant of {parseInt-string} that parses a substring of `input` located between position `begin` (included) and
     * `end` (excluded).
     *
     * Requirements:
     * - The substring must be formatted as `[-+]?[0-9]*`
     * - The result must fit in an `int256` type.
     */
    function parseInt(string memory input, uint256 begin, uint256 end) internal pure returns (int256) {
        (bool success, int256 value) = tryParseInt(input, begin, end);
        if (!success) revert StringsInvalidChar();
        return value;
    }

    /**
     * @dev Variant of {parseInt-string} that returns false if the parsing fails because of an invalid character or if
     * the result does not fit in a `int256`.
     *
     * NOTE: This function will revert if the absolute value of the result does not fit in a `uint256`.
     */
    function tryParseInt(string memory input) internal pure returns (bool success, int256 value) {
        return _tryParseIntUncheckedBounds(input, 0, bytes(input).length);
    }

    uint256 private constant ABS_MIN_INT256 = 2 ** 255;

    /**
     * @dev Variant of {parseInt-string-uint256-uint256} that returns false if the parsing fails because of an invalid
     * character or if the result does not fit in a `int256`.
     *
     * NOTE: This function will revert if the absolute value of the result does not fit in a `uint256`.
     */
    function tryParseInt(
        string memory input,
        uint256 begin,
        uint256 end
    ) internal pure returns (bool success, int256 value) {
        if (end > bytes(input).length || begin > end) return (false, 0);
        return _tryParseIntUncheckedBounds(input, begin, end);
    }

    /**
     * @dev Implementation of {tryParseInt-string-uint256-uint256} that does not check bounds. Caller should make sure that
     * `begin <= end <= input.length`. Other inputs would result in undefined behavior.
     */
    function _tryParseIntUncheckedBounds(
        string memory input,
        uint256 begin,
        uint256 end
    ) private pure returns (bool success, int256 value) {
        bytes memory buffer = bytes(input);

        // Check presence of a negative sign.
        bytes1 sign = begin == end ? bytes1(0) : bytes1(_unsafeReadBytesOffset(buffer, begin)); // don't do out-of-bound (possibly unsafe) read if sub-string is empty
        bool positiveSign = sign == bytes1("+");
        bool negativeSign = sign == bytes1("-");
        uint256 offset = (positiveSign || negativeSign).toUint();

        (bool absSuccess, uint256 absValue) = tryParseUint(input, begin + offset, end);

        if (absSuccess && absValue < ABS_MIN_INT256) {
            return (true, negativeSign ? -int256(absValue) : int256(absValue));
        } else if (absSuccess && negativeSign && absValue == ABS_MIN_INT256) {
            return (true, type(int256).min);
        } else return (false, 0);
    }

    /**
     * @dev Parse a hexadecimal string (with or without "0x" prefix), and returns the value as a `uint256`.
     *
     * Requirements:
     * - The string must be formatted as `(0x)?[0-9a-fA-F]*`
     * - The result must fit in an `uint256` type.
     */
    function parseHexUint(string memory input) internal pure returns (uint256) {
        return parseHexUint(input, 0, bytes(input).length);
    }

    /**
     * @dev Variant of {parseHexUint-string} that parses a substring of `input` located between position `begin` (included) and
     * `end` (excluded).
     *
     * Requirements:
     * - The substring must be formatted as `(0x)?[0-9a-fA-F]*`
     * - The result must fit in an `uint256` type.
     */
    function parseHexUint(string memory input, uint256 begin, uint256 end) internal pure returns (uint256) {
        (bool success, uint256 value) = tryParseHexUint(input, begin, end);
        if (!success) revert StringsInvalidChar();
        return value;
    }

    /**
     * @dev Variant of {parseHexUint-string} that returns false if the parsing fails because of an invalid character.
     *
     * NOTE: This function will revert if the result does not fit in a `uint256`.
     */
    function tryParseHexUint(string memory input) internal pure returns (bool success, uint256 value) {
        return _tryParseHexUintUncheckedBounds(input, 0, bytes(input).length);
    }

    /**
     * @dev Variant of {parseHexUint-string-uint256-uint256} that returns false if the parsing fails because of an
     * invalid character.
     *
     * NOTE: This function will revert if the result does not fit in a `uint256`.
     */
    function tryParseHexUint(
        string memory input,
        uint256 begin,
        uint256 end
    ) internal pure returns (bool success, uint256 value) {
        if (end > bytes(input).length || begin > end) return (false, 0);
        return _tryParseHexUintUncheckedBounds(input, begin, end);
    }

    /**
     * @dev Implementation of {tryParseHexUint-string-uint256-uint256} that does not check bounds. Caller should make sure that
     * `begin <= end <= input.length`. Other inputs would result in undefined behavior.
     */
    function _tryParseHexUintUncheckedBounds(
        string memory input,
        uint256 begin,
        uint256 end
    ) private pure returns (bool success, uint256 value) {
        bytes memory buffer = bytes(input);

        // skip 0x prefix if present
        bool hasPrefix = (end > begin + 1) && bytes2(_unsafeReadBytesOffset(buffer, begin)) == bytes2("0x"); // don't do out-of-bound (possibly unsafe) read if sub-string is empty
        uint256 offset = hasPrefix.toUint() * 2;

        uint256 result = 0;
        for (uint256 i = begin + offset; i < end; ++i) {
            uint8 chr = _tryParseChr(bytes1(_unsafeReadBytesOffset(buffer, i)));
            if (chr > 15) return (false, 0);
            result *= 16;
            unchecked {
                // Multiplying by 16 is equivalent to a shift of 4 bits (with additional overflow check).
                // This guarantees that adding a value < 16 will not cause an overflow, hence the unchecked.
                result += chr;
            }
        }
        return (true, result);
    }

    /**
     * @dev Parse a hexadecimal string (with or without "0x" prefix), and returns the value as an `address`.
     *
     * Requirements:
     * - The string must be formatted as `(0x)?[0-9a-fA-F]{40}`
     */
    function parseAddress(string memory input) internal pure returns (address) {
        return parseAddress(input, 0, bytes(input).length);
    }

    /**
     * @dev Variant of {parseAddress-string} that parses a substring of `input` located between position `begin` (included) and
     * `end` (excluded).
     *
     * Requirements:
     * - The substring must be formatted as `(0x)?[0-9a-fA-F]{40}`
     */
    function parseAddress(string memory input, uint256 begin, uint256 end) internal pure returns (address) {
        (bool success, address value) = tryParseAddress(input, begin, end);
        if (!success) revert StringsInvalidAddressFormat();
        return value;
    }

    /**
     * @dev Variant of {parseAddress-string} that returns false if the parsing fails because the input is not a properly
     * formatted address. See {parseAddress-string} requirements.
     */
    function tryParseAddress(string memory input) internal pure returns (bool success, address value) {
        return tryParseAddress(input, 0, bytes(input).length);
    }

    /**
     * @dev Variant of {parseAddress-string-uint256-uint256} that returns false if the parsing fails because input is not a properly
     * formatted address. See {parseAddress-string-uint256-uint256} requirements.
     */
    function tryParseAddress(
        string memory input,
        uint256 begin,
        uint256 end
    ) internal pure returns (bool success, address value) {
        if (end > bytes(input).length || begin > end) return (false, address(0));

        bool hasPrefix = (end > begin + 1) && bytes2(_unsafeReadBytesOffset(bytes(input), begin)) == bytes2("0x"); // don't do out-of-bound (possibly unsafe) read if sub-string is empty
        uint256 expectedLength = 40 + hasPrefix.toUint() * 2;

        // check that input is the correct length
        if (end - begin == expectedLength) {
            // length guarantees that this does not overflow, and value is at most type(uint160).max
            (bool s, uint256 v) = _tryParseHexUintUncheckedBounds(input, begin, end);
            return (s, address(uint160(v)));
        } else {
            return (false, address(0));
        }
    }

    function _tryParseChr(bytes1 chr) private pure returns (uint8) {
        uint8 value = uint8(chr);

        // Try to parse `chr`:
        // - Case 1: [0-9]
        // - Case 2: [a-f]
        // - Case 3: [A-F]
        // - otherwise not supported
        unchecked {
            if (value > 47 && value < 58) value -= 48;
            else if (value > 96 && value < 103) value -= 87;
            else if (value > 64 && value < 71) value -= 55;
            else return type(uint8).max;
        }

        return value;
    }

    /**
     * @dev Escape special characters in JSON strings. This can be useful to prevent JSON injection in NFT metadata.
     *
     * WARNING: This function should only be used in double quoted JSON strings. Single quotes are not escaped.
     *
     * NOTE: This function escapes backslashes (including those in \uXXXX sequences) and the characters in ranges
     * defined in section 2.5 of RFC-4627 (U+0000 to U+001F, U+0022 and U+005C). All control characters in U+0000
     * to U+001F are escaped (\b, \t, \n, \f, \r use short form; others use \u00XX). ECMAScript's `JSON.parse` does
     * recover escaped unicode characters that are not in this range, but other tooling may provide different results.
     */
    function escapeJSON(string memory input) internal pure returns (string memory) {
        bytes memory buffer = bytes(input);

        // Put output at the FMP. Memory will be reserved later when we figure out the actual length of the escaped
        // string. All write are done using _unsafeWriteBytesOffset, which avoid the (expensive) length checks for
        // each character written.
        bytes memory output;
        assembly ("memory-safe") {
            output := mload(0x40)
        }
        uint256 outputLength = 0;

        for (uint256 i = 0; i < buffer.length; ++i) {
            uint8 char = uint8(bytes1(_unsafeReadBytesOffset(buffer, i)));
            if (((SPECIAL_CHARS_LOOKUP & (1 << char)) != 0)) {
                _unsafeWriteBytesOffset(output, outputLength++, "\\");
                if (char == 0x08) _unsafeWriteBytesOffset(output, outputLength++, "b");
                else if (char == 0x09) _unsafeWriteBytesOffset(output, outputLength++, "t");
                else if (char == 0x0a) _unsafeWriteBytesOffset(output, outputLength++, "n");
                else if (char == 0x0c) _unsafeWriteBytesOffset(output, outputLength++, "f");
                else if (char == 0x0d) _unsafeWriteBytesOffset(output, outputLength++, "r");
                else if (char == 0x5c) _unsafeWriteBytesOffset(output, outputLength++, "\\");
                else if (char == 0x22) {
                    // solhint-disable-next-line quotes
                    _unsafeWriteBytesOffset(output, outputLength++, '"');
                } else {
                    // U+0000 to U+001F without short form: output \u00XX
                    _unsafeWriteBytesOffset(output, outputLength++, "u");
                    _unsafeWriteBytesOffset(output, outputLength++, "0");
                    _unsafeWriteBytesOffset(output, outputLength++, "0");
                    _unsafeWriteBytesOffset(output, outputLength++, HEX_DIGITS[char >> 4]);
                    _unsafeWriteBytesOffset(output, outputLength++, HEX_DIGITS[char & 0x0f]);
                }
            } else {
                _unsafeWriteBytesOffset(output, outputLength++, bytes1(char));
            }
        }
        // write the actual length and reserve memory
        assembly ("memory-safe") {
            mstore(output, outputLength)
            mstore(0x40, add(output, add(outputLength, 0x20)))
        }

        return string(output);
    }

    /**
     * @dev Reads a bytes32 from a bytes array without bounds checking.
     *
     * NOTE: making this function internal would mean it could be used with memory unsafe offset, and marking the
     * assembly block as such would prevent some optimizations.
     */
    function _unsafeReadBytesOffset(bytes memory buffer, uint256 offset) private pure returns (bytes32 value) {
        // This is not memory safe in the general case, but all calls to this private function are within bounds.
        assembly ("memory-safe") {
            value := mload(add(add(buffer, 0x20), offset))
        }
    }

    /**
     * @dev Write a bytes1 to a bytes array without bounds checking.
     *
     * NOTE: making this function internal would mean it could be used with memory unsafe offset, and marking the
     * assembly block as such would prevent some optimizations.
     */
    function _unsafeWriteBytesOffset(bytes memory buffer, uint256 offset, bytes1 value) private pure {
        // This is not memory safe in the general case, but all calls to this private function are within bounds.
        assembly ("memory-safe") {
            mstore8(add(add(buffer, 0x20), offset), shr(248, value))
        }
    }
}

// lib/openzeppelin-contracts/utils/cryptography/WebAuthn.sol

// OpenZeppelin Contracts (last updated v5.6.0) (utils/cryptography/WebAuthn.sol)

/**
 * @dev Library for verifying WebAuthn Authentication Assertions.
 *
 * WebAuthn enables strong authentication for smart contracts using
 * https://docs.openzeppelin.com/contracts/5.x/api/utils#P256[P256]
 * as an alternative to traditional secp256k1 ECDSA signatures. This library verifies
 * signatures generated during WebAuthn authentication ceremonies as specified in the
 * https://www.w3.org/TR/webauthn-2/[WebAuthn Level 2 standard].
 *
 * For blockchain use cases, the following WebAuthn validations are intentionally omitted:
 *
 * * Origin validation: Origin verification in `clientDataJSON` is omitted. This check is the
 *   responsibility of the authenticator and does not have a meaningful on-chain use case; standard
 *   authenticators implement proper origin validation before signing.
 * * RP ID hash validation: Verification of `rpIdHash` in authenticatorData against expected
 *   RP ID hash is omitted. This check is the responsibility of the authenticator and does not have
 *   a meaningful on-chain use case; it is typically enforced at the platform level.
 * * Signature counter: Verification of signature counter increments is omitted. The
 *   signature counter is maintained by authenticators per the WebAuthn spec to detect
 *   credential cloning, but validating it requires storing per-credential mutable state
 *   (the last seen counter value) which is impractical for most smart contract applications.
 *   Additionally, counter enforcement is primarily an authenticator responsibility, not a
 *   contract-level concern.
 * * Extension outputs: Extension output value verification is omitted as these are not
 *   essential for core authentication security in blockchain applications.
 * * Attestation: Attestation object verification is omitted as this implementation
 *   focuses on authentication (`webauthn.get`) rather than registration ceremonies.
 *
 * Inspired by:
 *
 * * https://github.com/daimo-eth/p256-verifier/blob/master/src/WebAuthn.sol[daimo-eth implementation]
 * * https://github.com/base/webauthn-sol/blob/main/src/WebAuthn.sol[base implementation]
 */
library WebAuthn {
    struct WebAuthnAuth {
        bytes32 r; /// The r value of secp256r1 signature
        bytes32 s; /// The s value of secp256r1 signature
        uint256 challengeIndex; /// The index at which "challenge":"..." occurs in `clientDataJSON`.
        uint256 typeIndex; /// The index at which "type":"..." occurs in `clientDataJSON`.
        /// The WebAuthn authenticator data.
        /// https://www.w3.org/TR/webauthn-2/#dom-authenticatorassertionresponse-authenticatordata
        bytes authenticatorData;
        /// The WebAuthn client data JSON.
        /// https://www.w3.org/TR/webauthn-2/#dom-authenticatorresponse-clientdatajson
        string clientDataJSON;
    }

    /// @dev Bit 0 of the authenticator data flags: "User Present" bit.
    bytes1 internal constant AUTH_DATA_FLAGS_UP = 0x01;
    /// @dev Bit 2 of the authenticator data flags: "User Verified" bit.
    bytes1 internal constant AUTH_DATA_FLAGS_UV = 0x04;
    /// @dev Bit 3 of the authenticator data flags: "Backup Eligibility" bit.
    bytes1 internal constant AUTH_DATA_FLAGS_BE = 0x08;
    /// @dev Bit 4 of the authenticator data flags: "Backup State" bit.
    bytes1 internal constant AUTH_DATA_FLAGS_BS = 0x10;

    /**
     * @dev Performs standard verification of a WebAuthn Authentication Assertion.
     */
    function verify(
        bytes memory challenge,
        WebAuthnAuth memory auth,
        bytes32 qx,
        bytes32 qy
    ) internal view returns (bool) {
        return verify(challenge, auth, qx, qy, true);
    }

    /**
     * @dev Performs verification of a WebAuthn Authentication Assertion. This variants allow the caller to select
     * whether of not to require the UV flag (step 17).
     *
     * Verifies:
     *
     * 1. Type is "webauthn.get" (see {_validateExpectedTypeHash})
     * 2. Challenge matches the expected value (see {_validateChallenge})
     * 3. Cryptographic signature is valid for the given public key
     * 4. confirming physical user presence during authentication
     * 5. (if `requireUV` is true) confirming stronger user authentication (biometrics/PIN)
     * 6. Backup Eligibility (`BE`) and Backup State (BS) bits relationship is valid
     */
    function verify(
        bytes memory challenge,
        WebAuthnAuth memory auth,
        bytes32 qx,
        bytes32 qy,
        bool requireUV
    ) internal view returns (bool) {
        // Verify authenticator data has sufficient length (37 bytes minimum):
        // - 32 bytes for rpIdHash
        // - 1 byte for flags
        // - 4 bytes for signature counter
        return
            auth.authenticatorData.length > 36 &&
            _validateExpectedTypeHash(auth.clientDataJSON, auth.typeIndex) && // 11
            _validateChallenge(auth.clientDataJSON, auth.challengeIndex, challenge) && // 12
            _validateUserPresentBitSet(auth.authenticatorData[32]) && // 16
            (!requireUV || _validateUserVerifiedBitSet(auth.authenticatorData[32])) && // 17
            _validateBackupEligibilityAndState(auth.authenticatorData[32]) && // Consistency check
            // P256.verify handles signature malleability internally
            P256.verify(
                sha256(
                    abi.encodePacked(
                        auth.authenticatorData,
                        sha256(bytes(auth.clientDataJSON)) // 19
                    )
                ),
                auth.r,
                auth.s,
                qx,
                qy
            ); // 20
    }

    /**
     * @dev Validates that the https://www.w3.org/TR/webauthn-2/#type[Type] field in the client data JSON is set to
     * "webauthn.get".
     *
     * Step 11 in https://www.w3.org/TR/webauthn-2/#sctn-verifying-assertion[verifying an assertion].
     */
    function _validateExpectedTypeHash(
        string memory clientDataJSON,
        uint256 typeIndex
    ) private pure returns (bool success) {
        assembly ("memory-safe") {
            success := and(
                // clientDataJson.length >= typeIndex + 21
                gt(mload(clientDataJSON), add(typeIndex, 20)),
                eq(
                    // get 32 bytes starting at index typexIndex in clientDataJSON, and keep the leftmost 21 bytes
                    and(mload(add(add(clientDataJSON, 0x20), typeIndex)), shl(88, not(0))),
                    // solhint-disable-next-line quotes
                    '"type":"webauthn.get"'
                )
            )
        }
    }

    /**
     * @dev Validates that the challenge in the client data JSON matches the `expectedChallenge`.
     *
     * Step 12 in https://www.w3.org/TR/webauthn-2/#sctn-verifying-assertion[verifying an assertion].
     */
    function _validateChallenge(
        string memory clientDataJSON,
        uint256 challengeIndex,
        bytes memory challenge
    ) private pure returns (bool) {
        // solhint-disable-next-line quotes
        string memory expectedChallenge = string.concat('"challenge":"', Base64.encodeURL(challenge), '"');
        string memory actualChallenge = string(
            Bytes.slice(
                bytes(clientDataJSON),
                challengeIndex,
                Math.saturatingAdd(challengeIndex, bytes(expectedChallenge).length)
            )
        );

        return Strings.equal(actualChallenge, expectedChallenge);
    }

    /**
     * @dev Validates that the https://www.w3.org/TR/webauthn-2/#up[User Present (UP)] bit is set.
     *
     * Step 16 in https://www.w3.org/TR/webauthn-2/#sctn-verifying-assertion[verifying an assertion].
     *
     * NOTE: Required by WebAuthn spec but may be skipped for platform authenticators
     * (Touch ID, Windows Hello) in controlled environments. Enforce for public-facing apps.
     */
    function _validateUserPresentBitSet(bytes1 flags) private pure returns (bool) {
        return (flags & AUTH_DATA_FLAGS_UP) == AUTH_DATA_FLAGS_UP;
    }

    /**
     * @dev Validates that the https://www.w3.org/TR/webauthn-2/#uv[User Verified (UV)] bit is set.
     *
     * Step 17 in https://www.w3.org/TR/webauthn-2/#sctn-verifying-assertion[verifying an assertion].
     *
     * The UV bit indicates whether the user was verified using a stronger identification method
     * (biometrics, PIN, password). While optional, requiring UV=1 is recommended for:
     *
     * * High-value transactions and sensitive operations
     * * Account recovery and critical settings changes
     * * Privileged operations
     *
     * NOTE: For routine operations or when using hardware authenticators without verification capabilities,
     * `UV=0` may be acceptable. The choice of whether to require UV represents a security vs. usability
     * tradeoff - for blockchain applications handling valuable assets, requiring UV is generally safer.
     */
    function _validateUserVerifiedBitSet(bytes1 flags) private pure returns (bool) {
        return (flags & AUTH_DATA_FLAGS_UV) == AUTH_DATA_FLAGS_UV;
    }

    /**
     * @dev Validates the relationship between Backup Eligibility (`BE`) and Backup State (`BS`) bits
     * according to the WebAuthn specification.
     *
     * The function enforces that if a credential is backed up (`BS=1`), it must also be eligible
     * for backup (`BE=1`). This prevents unauthorized credential backup and ensures compliance
     * with the WebAuthn spec.
     *
     * Returns true in these valid states:
     *
     * * `BE=1`, `BS=0`: Credential is eligible but not backed up
     * * `BE=1`, `BS=1`: Credential is eligible and backed up
     * * `BE=0`, `BS=0`: Credential is not eligible and not backed up
     *
     * Returns false only when `BE=0` and `BS=1`, which is an invalid state indicating
     * a credential that's backed up but not eligible for backup.
     *
     * NOTE: While the WebAuthn spec defines this relationship between `BE` and `BS` bits,
     * validating it is not explicitly required as part of the core verification procedure.
     * Some implementations may choose to skip this check for broader authenticator
     * compatibility or when the application's threat model doesn't consider credential
     * syncing a major risk.
     */
    function _validateBackupEligibilityAndState(bytes1 flags) private pure returns (bool) {
        return (flags & AUTH_DATA_FLAGS_BE) == AUTH_DATA_FLAGS_BE || (flags & AUTH_DATA_FLAGS_BS) == 0;
    }

    /**
     * @dev Verifies that calldata bytes (`input`) represents a valid `WebAuthnAuth` object. If encoding is valid,
     * returns true and the calldata view at the object. Otherwise, returns false and an invalid calldata object.
     *
     * NOTE: The returned `auth` object should not be accessed if `success` is false. Trying to access the data may
     * cause revert/panic.
     */
    function tryDecodeAuth(bytes calldata input) internal pure returns (bool success, WebAuthnAuth calldata auth) {
        assembly ("memory-safe") {
            auth := input.offset
        }

        // Minimum length to hold 6 objects (32 bytes each)
        if (input.length < 0xC0) return (false, auth);

        // Get offset of non-value-type elements relative to the input buffer
        uint256 authenticatorDataOffset = uint256(bytes32(input[0x80:]));
        uint256 clientDataJSONOffset = uint256(bytes32(input[0xa0:]));

        // The elements length (at the offset) should be 32 bytes long. We check that this is within the
        // buffer bounds. Since we know input.length is at least 32, we can subtract with no overflow risk.
        if (input.length - 0x20 < authenticatorDataOffset || input.length - 0x20 < clientDataJSONOffset)
            return (false, auth);

        // Get the lengths. offset + 32 is bounded by input.length so it does not overflow.
        uint256 authenticatorDataLength = uint256(bytes32(input[authenticatorDataOffset:]));
        uint256 clientDataJSONLength = uint256(bytes32(input[clientDataJSONOffset:]));

        // Check that the input buffer is long enough to store the non-value-type elements
        // Since we know input.length is at least xxxOffset + 32, we can subtract with no overflow risk.
        if (
            input.length - authenticatorDataOffset - 0x20 < authenticatorDataLength ||
            input.length - clientDataJSONOffset - 0x20 < clientDataJSONLength
        ) return (false, auth);

        return (true, auth);
    }
}

// src/TrustJournal.sol

/// @title TrustJournal — the trust record on both lanes (change order 10.5)
/// @notice Forwards the role-signed (ML-DSA-87) trust actions — machine revocation, release recall, sealed-fix
///         publication — to the BRONT registries AND, in the same transaction, writes a journal entry on QoreChain's
///         Native lane (CosmWasm) through the Cross-VM bridge precompile at 0x…0901. If the Native write fails, the
///         whole transaction reverts, the EVM action included (atomic). The registries authorise by ML-DSA-87
///         signature, not by msg.sender, so forwarding through this contract changes nothing about who may act.
/// @dev Bridge: `executeCrossVMCall(uint8 targetVM, string targetContract, bytes payload) returns (bytes)`, targetVM 1 =
///      CosmWasm (qorechain/qorechain-core docs/CROSSVM.md). Only governance-allowlisted Native contracts are reachable;
///      Diana's code upload is closed (`code_upload_access = Nobody`), so the journal is the allowlisted, append-only
///      `qday-receipts` book from the official Workshop 3 (qorechain/build-before-qday workshop-3/02-cross-vm, governance
///      proposal 40): `{"record":{"note":"..."}}`, 1–140 characters, the sender recorded as this contract's qor1 account.
///      A call to a non-contract "succeeds" with empty data (Workshop 3 README), so empty data is treated as failure.
contract TrustJournal {
    address internal constant BRIDGE = address(uint160(0x0901));
    uint8 internal constant NATIVE_VM = 1;

    ReleaseRegistry public immutable releases;
    FleetRegistry public immutable fleet;
    FixChannel public immutable fixes;
    string public receipts; // the Native journal contract (qor1…)
    uint256 public entries;

    error JournalWriteFailed(bytes reason);

    event Journaled(uint256 indexed entry, string kind, bytes32 indexed ref, string note, bytes nativeReceipt);

    constructor(ReleaseRegistry releases_, FleetRegistry fleet_, FixChannel fixes_, string memory receipts_) {
        releases = releases_;
        fleet = fleet_;
        fixes = fixes_;
        receipts = receipts_;
    }

    /// @notice Operator-signed revocation + journal entry, atomically.
    function revokeMachine(bytes32 machineId, bytes calldata operatorPubkey, uint256 nonce, uint256 deadline, bytes calldata sig) external {
        fleet.revokeMachine(machineId, operatorPubkey, nonce, deadline, sig);
        _journal("revoke", machineId, string.concat("BRONT revoke machine ", _short(machineId)));
    }

    /// @notice One recall vote; when it completes the 2-of-3 recall, the recall is journaled in the same transaction.
    function recallRelease(
        uint256 releaseId,
        bytes32 reasonHash,
        uint8 severity,
        uint8 role,
        bytes calldata pubkey,
        uint256 nonce,
        uint256 deadline,
        bytes calldata sig
    ) external {
        releases.recallRelease(releaseId, reasonHash, severity, role, pubkey, nonce, deadline, sig);
        if (releases.getRelease(releaseId).recalled) {
            _journal(
                "recall",
                bytes32(releaseId),
                string.concat("BRONT recall release ", Strings.toString(releaseId), " severity ", Strings.toString(severity), " reason ", _short(reasonHash))
            );
        }
    }

    /// @notice One publishFix vote; when it completes 2-of-3, the sealed fix is journaled in the same transaction.
    function publishFix(
        uint256 recalledReleaseId,
        uint256 fixedReleaseId,
        bytes32 envelopeHash,
        bytes32 recipientsHash,
        uint32 recipientCount,
        string calldata vaultUri,
        uint8 role,
        bytes calldata pubkey,
        uint256 nonce,
        uint256 deadline,
        bytes calldata sig
    ) external {
        bytes32 fixId = fixes.publishFix(
            recalledReleaseId, fixedReleaseId, envelopeHash, recipientsHash, recipientCount, vaultUri, role, pubkey, nonce, deadline, sig
        );
        if (fixes.getFix(fixId).publishedAt != 0) {
            _journal(
                "fix",
                fixId,
                string.concat("BRONT fix ", _short(fixId), " release ", Strings.toString(recalledReleaseId), " to ", Strings.toString(fixedReleaseId))
            );
        }
    }

    /// @notice Demonstrates atomicity: revokes, then asks the Native journal to fail on purpose ({"fail":{}}). The
    ///         bridge reverts, so the revocation is undone too — the machine stays active. Always reverts.
    function revokeThenFailNative(bytes32 machineId, bytes calldata operatorPubkey, uint256 nonce, uint256 deadline, bytes calldata sig) external {
        fleet.revokeMachine(machineId, operatorPubkey, nonce, deadline, sig);
        _bridge(bytes('{"fail":{}}'));
    }

    function _journal(string memory kind, bytes32 ref, string memory note) internal {
        bytes memory nativeReceipt = _bridge(bytes(string.concat('{"record":{"note":"', note, '"}}')));
        uint256 n = ++entries;
        emit Journaled(n, kind, ref, note, nativeReceipt);
    }

    function _bridge(bytes memory payload) internal returns (bytes memory result) {
        (bool ok, bytes memory ret) =
            BRIDGE.call(abi.encodeWithSignature("executeCrossVMCall(uint8,string,bytes)", NATIVE_VM, receipts, payload));
        if (!ok || ret.length == 0) revert JournalWriteFailed(ret);
        result = abi.decode(ret, (bytes));
    }

    /// @dev first 8 bytes as 0x-hex (keeps the note under the journal's 140-character limit)
    function _short(bytes32 x) internal pure returns (string memory) {
        return Strings.toHexString(uint256(x) >> 192, 8);
    }
}

// src/MachineWallet.sol

// OpenZeppelin Contracts 5.6.1 (MIT, audited): WebAuthn assertion + P-256 verification. Diana has no RIP-7212
// precompile (probed 1 Dec 2026: 0x…0100 has no code), so OZ P256 falls back to its Solidity implementation.

/// @title MachineWallet — the Trust Gate, two-sided (v4)
/// @notice A machine pays ANOTHER MACHINE (a provider) only if, right now:
///         the payer has (1) an active maker credential, (2) fresh attestation, (3) approved firmware it actually
///         runs, (4) a policy for that service category — within the category's daily cap and per-payment maximum,
///         and, if the operator listed approved providers, to one of them — (5) no revocation; (6) its release is
///         not recalled; and the PROVIDER is itself a registered provider of that category, active, freshly attested
///         on an approved, non-recalled release. Money goes into escrow; the provider's ML-DSA-87 delivery receipt
///         releases it, or the payer reclaims it after RECEIPT_WINDOW blocks.
///         v4 (change orders 9.4 + 10.3): per-category caps, per-payment maximum, approved providers, a single-use
///         expiring operator override for one payment above the caps, and machines with a bound hardware key
///         (passkey) must also present a WebAuthn P-256 assertion over the same payment.
///         Token: fUSD on Diana (0x97143B771D34ddb9130b807b135Ae675A5a963CA, 6 decimals; DEPLOYMENTS.md).
contract MachineWallet is PQAuth {
    bytes32 public constant SET_POLICY_TYPEHASH = keccak256(
        "SetPolicy(bytes32 machineId,bytes32[] categories,uint256[] dailyCaps,uint256[] perTxMax,bytes32[] providers,uint256 nonce,uint256 deadline)"
    );
    /// The payer signs the firmware it is RUNNING (must equal what it attested), the provider and the category.
    bytes32 public constant PAY_SERVICE_TYPEHASH = keccak256(
        "PayService(bytes32 machineId,bytes32 providerId,bytes32 category,uint32 version,bytes32 manifestHash,uint256 amount,uint256 nonce,uint256 deadline)"
    );
    /// The operator lets ONE payment (identified by the hash of the payer's signed PayService message) exceed caps.
    bytes32 public constant OVERRIDE_TYPEHASH = keccak256("Override(bytes32 machineId,bytes32 paymentHash,uint256 expiresAt)");
    bytes32 public constant CONFIRM_DELIVERY_TYPEHASH = keccak256(
        "ConfirmDelivery(bytes32 paymentId,uint256 units,bytes32 resultHash,uint256 nonce,uint256 deadline)"
    );
    bytes32 public constant RECLAIM_TYPEHASH = keccak256("Reclaim(bytes32 paymentId,uint256 nonce,uint256 deadline)");
    bytes32 public constant WITHDRAW_TYPEHASH =
        keccak256("Withdraw(bytes32 machineId,address to,uint256 amount,uint256 nonce,uint256 deadline)");

    // ProviderNotTrusted reason codes
    uint8 public constant PROVIDER_NOT_A_PROVIDER = 1;
    uint8 public constant PROVIDER_NO_CREDENTIAL = 2;
    uint8 public constant PROVIDER_REVOKED = 3;
    uint8 public constant PROVIDER_STALE = 4;
    uint8 public constant PROVIDER_FIRMWARE = 5; // not approved, or recalled
    uint8 public constant PROVIDER_WRONG_CATEGORY = 6;

    uint8 public constant ESCROWED = 1;
    uint8 public constant RELEASED = 2;
    uint8 public constant RECLAIMED = 3;

    uint8 internal constant MODE_PLAIN = 0;
    uint8 internal constant MODE_OVERRIDE = 1;
    uint8 internal constant MODE_PASSKEY = 2;

    struct PayArgs {
        bytes32 machineId;
        bytes32 providerId;
        bytes32 category;
        uint32 version;
        bytes32 manifestHash;
        uint256 amount;
        uint256 nonce;
        uint256 deadline;
    }

    struct Policy {
        uint64 epoch; // bumps on every setPolicy so old categories and providers drop out
        bool set;
        bool providersRestricted; // false: any trusted provider of an allowed category
    }

    struct CategoryPolicy {
        uint256 dailyCap;
        uint256 perTxMax;
        uint64 epoch;
    }

    struct Payment {
        bytes32 payer;
        bytes32 provider;
        bytes32 category;
        uint256 amount;
        uint64 createdBlock;
        uint8 status; // ESCROWED | RELEASED | RECLAIMED
        uint256 units;
        bytes32 resultHash;
    }

    IERC20 public immutable token;
    ReleaseRegistry public immutable releases;
    FleetRegistry public immutable fleet;
    Attestation public immutable attestation;
    HardwareKeyRegistry public immutable hardwareKeys;
    uint256 public immutable freshness; // seconds an attestation stays fresh
    uint64 public immutable receiptWindow; // blocks a provider has to confirm delivery

    mapping(bytes32 => uint256) public balanceOf; // machineId => fUSD held for it (providers earn into it)
    mapping(bytes32 => Policy) public policies;
    mapping(bytes32 => mapping(bytes32 => CategoryPolicy)) public categoryPolicy; // machine => category => policy
    mapping(bytes32 => mapping(bytes32 => uint64)) internal _providerEpoch; // machine => provider => epoch
    mapping(bytes32 => mapping(uint256 => uint256)) public spentOnDay; // machine => day => all categories (incl. escrow)
    mapping(bytes32 => mapping(bytes32 => mapping(uint256 => uint256))) public categorySpentOnDay; // machine => cat => day
    mapping(bytes32 => bool) public overrideUsed; // paymentHash => used
    mapping(bytes32 => Payment) internal _payments;

    // the payer's checks, one error each
    error NoMakerCredential();
    error MachineRevoked();
    error AttestationStale(uint64 lastFreshAt);
    error FirmwareNotApproved(uint32 version);
    error FirmwareMismatch(uint32 runningVersion, uint32 attestedVersion);
    error ReleaseRecalled();
    error NoPolicy();
    error CategoryNotAllowed(bytes32 category);
    error ProviderNotApproved(bytes32 providerId);
    // the other side
    error ProviderNotTrusted(uint8 reason);
    // limits
    error OverDailyCap(uint256 spentToday, uint256 amount, uint256 dailyCap);
    error OverPerTxMax(uint256 amount, uint256 perTxMax);
    error InsufficientBalance(uint256 balance, uint256 amount);
    error PolicyLengthMismatch();
    // override + hardware key
    error OverrideExpired(uint256 expiresAt);
    error OverrideAlreadyUsed();
    error HardwareKeyRequired();
    error NoHardwareKey();
    error InvalidHardwareSignature();
    // escrow + misc
    error UnknownMachine();
    error ZeroAmount();
    error TokenTransferFailed();
    error PaymentExists();
    error UnknownPayment();
    error PaymentNotEscrowed(uint8 status);
    error ReceiptWindowOpen(uint64 openUntilBlock);

    event Deposited(bytes32 indexed machineId, address indexed from, uint256 amount);
    event PolicySet(bytes32 indexed machineId, bytes32[] categories, uint256[] dailyCaps, uint256[] perTxMax, bytes32[] providers);
    event PaymentEscrowed(bytes32 indexed paymentId, bytes32 indexed payer, bytes32 indexed provider, bytes32 category, uint256 amount, uint256 spentToday);
    event OverrideUsed(bytes32 indexed paymentId, bytes32 indexed machineId, bytes32 paymentHash);
    event PasskeyVerified(bytes32 indexed paymentId, bytes32 indexed machineId);
    event DeliveryConfirmed(bytes32 indexed paymentId, bytes32 indexed provider, uint256 units, bytes32 resultHash);
    event PaymentReclaimed(bytes32 indexed paymentId, bytes32 indexed payer, uint256 amount);
    event Withdrawn(bytes32 indexed machineId, address indexed to, uint256 amount);

    constructor(
        IERC20 token_,
        ReleaseRegistry releases_,
        FleetRegistry fleet_,
        Attestation attestation_,
        HardwareKeyRegistry hardwareKeys_,
        uint256 freshness_,
        uint64 receiptWindow_
    ) {
        token = token_;
        releases = releases_;
        fleet = fleet_;
        attestation = attestation_;
        hardwareKeys = hardwareKeys_;
        freshness = freshness_;
        receiptWindow = receiptWindow_;
    }

    /// @notice Fund a machine. Approve this contract for the EXACT amount first.
    function deposit(bytes32 machineId, uint256 amount) external {
        if (!fleet.getMachine(machineId).registered) revert UnknownMachine();
        if (amount == 0) revert ZeroAmount();
        balanceOf[machineId] += amount;
        _call(abi.encodeCall(IERC20.transferFrom, (msg.sender, address(this), amount)));
        emit Deposited(machineId, msg.sender, amount);
    }

    /// @notice Operator (ML-DSA-87) sets the machine's spending policy: per category a daily cap and a per-payment
    ///         maximum; optionally a list of approved providers (empty = any trusted provider of those categories).
    function setPolicy(
        bytes32 machineId,
        bytes32[] calldata categories,
        uint256[] calldata dailyCaps,
        uint256[] calldata perTxMax,
        bytes32[] calldata providers,
        bytes calldata operatorPubkey,
        uint256 nonce,
        uint256 deadline,
        bytes calldata sig
    ) external {
        if (!fleet.getMachine(machineId).registered) revert UnknownMachine();
        if (categories.length != dailyCaps.length || categories.length != perTxMax.length) revert PolicyLengthMismatch();
        _checkDeadline(deadline);
        bytes32 opHash = releases.roleKeyHash(releases.OPERATOR());
        _useNonce(opHash, nonce);
        _verifyPQ(
            operatorPubkey,
            opHash,
            abi.encode(
                DOMAIN, block.chainid, address(this), SET_POLICY_TYPEHASH,
                machineId, categories, dailyCaps, perTxMax, providers, nonce, deadline
            ),
            sig
        );
        Policy storage p = policies[machineId];
        p.epoch += 1;
        p.set = true;
        p.providersRestricted = providers.length > 0;
        for (uint256 i = 0; i < categories.length; i++) {
            categoryPolicy[machineId][categories[i]] = CategoryPolicy(dailyCaps[i], perTxMax[i], p.epoch);
        }
        for (uint256 i = 0; i < providers.length; i++) {
            _providerEpoch[machineId][providers[i]] = p.epoch;
        }
        emit PolicySet(machineId, categories, dailyCaps, perTxMax, providers);
    }

    /// @notice 0 when `providerId` is a trusted provider of `category` right now, else a ProviderNotTrusted reason.
    function providerTrust(bytes32 providerId, bytes32 category) public view returns (uint8) {
        FleetRegistry.Machine memory pm = fleet.getMachine(providerId);
        if (!pm.registered || pm.kind != 1) return PROVIDER_NOT_A_PROVIDER;
        if (!fleet.hasActiveCredential(providerId)) return PROVIDER_NO_CREDENTIAL;
        if (pm.revoked) return PROVIDER_REVOKED;
        uint64 fresh = attestation.lastFreshAt(providerId);
        if (fresh == 0 || uint256(fresh) + freshness < block.timestamp) return PROVIDER_STALE;
        uint32 fw = attestation.firmwareVersion(providerId);
        if (releases.approvedManifest(pm.deviceClass, fw) != attestation.firmwareManifest(providerId)) return PROVIDER_FIRMWARE;
        if (releases.isBlockedByRecall(attestation.lastReleaseId(providerId))) return PROVIDER_FIRMWARE;
        if (pm.serviceCategory != category) return PROVIDER_WRONG_CATEGORY;
        return 0;
    }

    /// @notice The bytes the payer signs with ML-DSA-87; their keccak256 is the `paymentHash` an override names and
    ///         the WebAuthn challenge a passkey signs.
    function payServiceMessage(PayArgs memory a) public view returns (bytes memory) {
        return abi.encode(
            DOMAIN, block.chainid, address(this), PAY_SERVICE_TYPEHASH,
            a.machineId, a.providerId, a.category, a.version, a.manifestHash, a.amount, a.nonce, a.deadline
        );
    }

    function payService(
        bytes32 machineId,
        bytes32 providerId,
        bytes32 category,
        uint32 version,
        bytes32 manifestHash,
        uint256 amount,
        uint256 nonce,
        uint256 deadline,
        bytes calldata machinePubkey,
        bytes calldata sig
    ) external returns (bytes32) {
        return _pay(PayArgs(machineId, providerId, category, version, manifestHash, amount, nonce, deadline), machinePubkey, sig, MODE_PLAIN);
    }

    /// @notice One payment above the category caps, allowed by a single-use, expiring operator ML-DSA-87 signature.
    function payServiceWithOverride(
        PayArgs calldata a,
        bytes calldata machinePubkey,
        bytes calldata sig,
        uint256 expiresAt,
        bytes calldata operatorPubkey,
        bytes calldata operatorSig
    ) external returns (bytes32) {
        if (block.timestamp > expiresAt) revert OverrideExpired(expiresAt);
        bytes32 paymentHash = keccak256(payServiceMessage(a));
        if (overrideUsed[paymentHash]) revert OverrideAlreadyUsed();
        _verifyPQ(
            operatorPubkey,
            releases.roleKeyHash(releases.OPERATOR()),
            abi.encode(DOMAIN, block.chainid, address(this), OVERRIDE_TYPEHASH, a.machineId, paymentHash, expiresAt),
            operatorSig
        );
        overrideUsed[paymentHash] = true;
        bytes32 paymentId = _pay(a, machinePubkey, sig, MODE_OVERRIDE);
        emit OverrideUsed(paymentId, a.machineId, paymentHash);
        return paymentId;
    }

    /// @notice Payment by a machine with a bound hardware key: the ML-DSA-87 signature AND a WebAuthn (passkey,
    ///         P-256) assertion whose challenge is keccak256 of the same signed PayService message.
    function payServiceWithPasskey(
        PayArgs calldata a,
        bytes calldata machinePubkey,
        bytes calldata sig,
        WebAuthn.WebAuthnAuth calldata auth
    ) external returns (bytes32) {
        (bool bound, bytes32 qx, bytes32 qy) = hardwareKeys.hardwareKey(a.machineId);
        if (!bound) revert NoHardwareKey();
        bytes memory challenge = abi.encodePacked(keccak256(payServiceMessage(a)));
        // requireUV = false: user PRESENCE is required (UP flag), biometric verification is optional
        if (!WebAuthn.verify(challenge, auth, qx, qy, false)) revert InvalidHardwareSignature();
        bytes32 paymentId = _pay(a, machinePubkey, sig, MODE_PASSKEY);
        emit PasskeyVerified(paymentId, a.machineId);
        return paymentId;
    }

    function _checkPayer(bytes32 machineId, uint32 version, bytes32 manifestHash) internal view returns (FleetRegistry.Machine memory m) {
        m = fleet.getMachine(machineId);
        // (1) active maker credential
        if (!fleet.hasActiveCredential(machineId)) revert NoMakerCredential();
        // (5) no revocation
        if (m.revoked) revert MachineRevoked();
        // (2) fresh attestation
        uint64 fresh = attestation.lastFreshAt(machineId);
        if (fresh == 0 || uint256(fresh) + freshness < block.timestamp) revert AttestationStale(fresh);
        // (3) approved firmware: the attested release is still approved, and the machine runs exactly it
        uint32 fw = attestation.firmwareVersion(machineId);
        bytes32 attestedManifest = attestation.firmwareManifest(machineId);
        if (releases.approvedManifest(m.deviceClass, fw) != attestedManifest) revert FirmwareNotApproved(fw);
        if (version != fw || manifestHash != attestedManifest) revert FirmwareMismatch(version, fw);
        // (6) recall: a fresh attestation does not save a recalled release
        if (releases.isBlockedByRecall(attestation.lastReleaseId(machineId))) revert ReleaseRecalled();
    }

    function _pay(PayArgs memory a, bytes calldata machinePubkey, bytes calldata sig, uint8 mode) internal returns (bytes32 paymentId) {
        FleetRegistry.Machine memory m = _checkPayer(a.machineId, a.version, a.manifestHash);
        // a machine with a hardware key pays only with both signatures
        if (mode != MODE_PASSKEY) {
            (bool bound,,) = hardwareKeys.hardwareKey(a.machineId);
            if (bound) revert HardwareKeyRequired();
        }
        // (4) valid spending policy for this category (+ approved provider when the operator listed some)
        Policy storage p = policies[a.machineId];
        if (!p.set) revert NoPolicy();
        CategoryPolicy memory cp = categoryPolicy[a.machineId][a.category];
        if (cp.epoch != p.epoch) revert CategoryNotAllowed(a.category);
        if (p.providersRestricted && _providerEpoch[a.machineId][a.providerId] != p.epoch) revert ProviderNotApproved(a.providerId);
        // the other side must be trusted too
        uint8 why = providerTrust(a.providerId, a.category);
        if (why != 0) revert ProviderNotTrusted(why);
        if (a.amount == 0) revert ZeroAmount();
        uint256 day = block.timestamp / 1 days;
        uint256 spent = categorySpentOnDay[a.machineId][a.category][day];
        if (mode != MODE_OVERRIDE) {
            if (a.amount > cp.perTxMax) revert OverPerTxMax(a.amount, cp.perTxMax);
            if (spent + a.amount > cp.dailyCap) revert OverDailyCap(spent, a.amount, cp.dailyCap);
        }
        if (balanceOf[a.machineId] < a.amount) revert InsufficientBalance(balanceOf[a.machineId], a.amount);
        // the payer's own ML-DSA-87 signature over this exact payment
        _checkDeadline(a.deadline);
        _useNonce(m.machineKeyHash, a.nonce);
        _verifyPQ(machinePubkey, m.machineKeyHash, payServiceMessage(a), sig);
        paymentId = keccak256(abi.encode(a.machineId, a.providerId, a.nonce));
        if (_payments[paymentId].status != 0) revert PaymentExists();
        _payments[paymentId] = Payment(a.machineId, a.providerId, a.category, a.amount, uint64(block.number), ESCROWED, 0, bytes32(0));
        categorySpentOnDay[a.machineId][a.category][day] = spent + a.amount;
        spentOnDay[a.machineId][day] += a.amount;
        balanceOf[a.machineId] -= a.amount;
        emit PaymentEscrowed(paymentId, a.machineId, a.providerId, a.category, a.amount, spent + a.amount);
    }

    /// @notice The provider's ML-DSA-87 delivery receipt releases the escrow into the provider's balance.
    function confirmDelivery(
        bytes32 paymentId,
        uint256 units,
        bytes32 resultHash,
        uint256 nonce,
        uint256 deadline,
        bytes calldata providerPubkey,
        bytes calldata sig
    ) external {
        Payment storage pay = _payments[paymentId];
        if (pay.status == 0) revert UnknownPayment();
        if (pay.status != ESCROWED) revert PaymentNotEscrowed(pay.status);
        FleetRegistry.Machine memory pm = fleet.getMachine(pay.provider);
        _checkDeadline(deadline);
        _useNonce(pm.machineKeyHash, nonce);
        _verifyPQ(
            providerPubkey,
            pm.machineKeyHash,
            abi.encode(DOMAIN, block.chainid, address(this), CONFIRM_DELIVERY_TYPEHASH, paymentId, units, resultHash, nonce, deadline),
            sig
        );
        pay.status = RELEASED;
        pay.units = units;
        pay.resultHash = resultHash;
        balanceOf[pay.provider] += pay.amount;
        emit DeliveryConfirmed(paymentId, pay.provider, units, resultHash);
    }

    /// @notice No receipt within the window: the payer takes its money back (signed by the payer machine).
    function reclaim(
        bytes32 paymentId,
        uint256 nonce,
        uint256 deadline,
        bytes calldata machinePubkey,
        bytes calldata sig
    ) external {
        Payment storage pay = _payments[paymentId];
        if (pay.status == 0) revert UnknownPayment();
        if (pay.status != ESCROWED) revert PaymentNotEscrowed(pay.status);
        uint64 openUntil = pay.createdBlock + receiptWindow;
        if (block.number <= openUntil) revert ReceiptWindowOpen(openUntil);
        FleetRegistry.Machine memory m = fleet.getMachine(pay.payer);
        _checkDeadline(deadline);
        _useNonce(m.machineKeyHash, nonce);
        _verifyPQ(
            machinePubkey,
            m.machineKeyHash,
            abi.encode(DOMAIN, block.chainid, address(this), RECLAIM_TYPEHASH, paymentId, nonce, deadline),
            sig
        );
        pay.status = RECLAIMED;
        balanceOf[pay.payer] += pay.amount;
        emit PaymentReclaimed(paymentId, pay.payer, pay.amount);
    }

    /// @notice A machine (typically a provider cashing out earnings) moves its balance to an address.
    ///         Signed by the machine's own ML-DSA-87 key; a revoked machine's balance is frozen.
    function withdraw(
        bytes32 machineId,
        address to,
        uint256 amount,
        uint256 nonce,
        uint256 deadline,
        bytes calldata machinePubkey,
        bytes calldata sig
    ) external {
        FleetRegistry.Machine memory m = fleet.getMachine(machineId);
        if (!m.registered) revert UnknownMachine();
        if (m.revoked) revert MachineRevoked();
        if (amount == 0) revert ZeroAmount();
        if (balanceOf[machineId] < amount) revert InsufficientBalance(balanceOf[machineId], amount);
        _checkDeadline(deadline);
        _useNonce(m.machineKeyHash, nonce);
        _verifyPQ(
            machinePubkey,
            m.machineKeyHash,
            abi.encode(DOMAIN, block.chainid, address(this), WITHDRAW_TYPEHASH, machineId, to, amount, nonce, deadline),
            sig
        );
        balanceOf[machineId] -= amount;
        _call(abi.encodeCall(IERC20.transfer, (to, amount)));
        emit Withdrawn(machineId, to, amount);
    }

    function getPayment(bytes32 paymentId) external view returns (Payment memory) {
        return _payments[paymentId];
    }

    function isCategoryAllowed(bytes32 machineId, bytes32 category) external view returns (bool) {
        Policy storage p = policies[machineId];
        return p.set && categoryPolicy[machineId][category].epoch == p.epoch;
    }

    function isProviderApproved(bytes32 machineId, bytes32 providerId) external view returns (bool) {
        Policy storage p = policies[machineId];
        return p.set && (!p.providersRestricted || _providerEpoch[machineId][providerId] == p.epoch);
    }

    /// @dev ERC-20 call that accepts tokens returning nothing or true.
    function _call(bytes memory data) internal {
        (bool ok, bytes memory ret) = address(token).call(data);
        if (!ok || (ret.length != 0 && !abi.decode(ret, (bool)))) revert TokenTransferFailed();
    }
}

// _flat/All.sol
