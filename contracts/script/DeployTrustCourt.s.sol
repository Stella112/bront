// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Script, console2} from "forge-std/Script.sol";
import {ReleaseRegistry} from "../src/ReleaseRegistry.sol";
import {RollupTrustCourt, IERC20Min} from "../src/RollupTrustCourt.sol";

/// Deploys RollupTrustCourt (change order 11.4) against the live ReleaseRegistry. Bond token: fUSD (test token).
/// Victim payee: the fleet operator's payout address (VICTIM). Minimum bond: 5 fUSD.
/// Run (from contracts/): RELEASES=.. FUSD=.. VICTIM=.. forge script script/DeployTrustCourt.s.sol --rpc-url diana --broadcast
contract DeployTrustCourt is Script {
    function run() external {
        require(block.chainid == 9800, "Diana only (EVM chain id 9800)");
        uint256 pk = vm.deriveKey(vm.envString("RELAYER_MNEMONIC"), "m/44'/60'/0'/0/", 0);
        vm.startBroadcast(pk);
        RollupTrustCourt c = new RollupTrustCourt(
            ReleaseRegistry(vm.envAddress("RELEASES")), IERC20Min(vm.envAddress("FUSD")), 5e6, vm.envAddress("VICTIM")
        );
        vm.stopBroadcast();
        console2.log("RollupTrustCourt", address(c));
    }
}
