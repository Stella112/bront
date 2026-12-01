// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Script, console2} from "forge-std/Script.sol";
import {ReleaseRegistry} from "../src/ReleaseRegistry.sol";
import {FleetRegistry} from "../src/FleetRegistry.sol";
import {FixChannel} from "../src/FixChannel.sol";
import {TrustJournal} from "../src/TrustJournal.sol";

/// Deploys TrustJournal (change order 10.5) against the live registries + FixChannel v3.1. The Native journal is the
/// governance-allowlisted `qday-receipts` contract (qorechain/build-before-qday workshop-3/02-cross-vm, proposal 40).
/// Run (from contracts/): RELEASES=.. FLEET=.. FIXES=.. forge script script/DeployTrustJournal.s.sol --rpc-url diana --broadcast
contract DeployTrustJournal is Script {
    string constant RECEIPTS = "qor1xjayq5ev55tkzpml9klxwyshr7gdrha0nurha9jhm0f0gdckksgs3gltw8";

    function run() external {
        require(block.chainid == 9800, "Diana only (EVM chain id 9800)");
        uint256 pk = vm.deriveKey(vm.envString("RELAYER_MNEMONIC"), "m/44'/60'/0'/0/", 0);
        vm.startBroadcast(pk);
        TrustJournal j = new TrustJournal(
            ReleaseRegistry(vm.envAddress("RELEASES")), FleetRegistry(vm.envAddress("FLEET")), FixChannel(vm.envAddress("FIXES")), RECEIPTS
        );
        vm.stopBroadcast();
        console2.log("TrustJournal", address(j));
    }
}
