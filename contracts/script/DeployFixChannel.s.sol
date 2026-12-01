// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Script, console2} from "forge-std/Script.sol";
import {ReleaseRegistry} from "../src/ReleaseRegistry.sol";
import {FleetRegistry} from "../src/FleetRegistry.sol";
import {FixChannel} from "../src/FixChannel.sol";

/// Redeploys ONLY FixChannel (v3.1: QCAI audit #1 fix — bounded recipients/acks so fixStats is bounded) against the
/// live v3 ReleaseRegistry + FleetRegistry. The previous FixChannel stays on-chain as history.
/// Prerequisite: an UNSCOPED EVM window (contract creation). Key: RELAYER_MNEMONIC index 0 (never printed).
/// Run (from contracts/): RELEASES=0x.. FLEET=0x.. forge script script/DeployFixChannel.s.sol --rpc-url diana --broadcast
contract DeployFixChannel is Script {
    function run() external {
        require(block.chainid == 9800, "Diana only (EVM chain id 9800)");
        uint256 pk = vm.deriveKey(vm.envString("RELAYER_MNEMONIC"), "m/44'/60'/0'/0/", 0);
        ReleaseRegistry releases = ReleaseRegistry(vm.envAddress("RELEASES"));
        FleetRegistry fleet = FleetRegistry(vm.envAddress("FLEET"));
        require(releases.rolesLocked(), "roles must be locked");
        vm.startBroadcast(pk);
        FixChannel fixes = new FixChannel(releases, fleet);
        vm.stopBroadcast();
        console2.log("FixChannel v3.1", address(fixes));
    }
}
