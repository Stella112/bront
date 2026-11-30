// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {IERC20} from "./interfaces/IERC20.sol";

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
