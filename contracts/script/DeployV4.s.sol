// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Script, console2} from "forge-std/Script.sol";
import {ReleaseRegistry} from "../src/ReleaseRegistry.sol";
import {FleetRegistry} from "../src/FleetRegistry.sol";
import {Attestation} from "../src/Attestation.sol";
import {MachineWallet} from "../src/MachineWallet.sol";
import {HardwareKeyRegistry} from "../src/HardwareKeyRegistry.sol";
import {IncidentFeed} from "../src/IncidentFeed.sol";
import {IERC20} from "../src/interfaces/IERC20.sol";

/// v4 (change orders 9.4, 10.3, 10.4): HardwareKeyRegistry + MachineWallet v4 + IncidentFeed, wired to the LIVE v3
/// ReleaseRegistry / FleetRegistry / Attestation (unchanged). The v3 MachineWallet stays on-chain as history.
/// Prerequisite: an UNSCOPED EVM window (contract creation). Key: RELAYER_MNEMONIC index 0 (never printed).
/// Run (from contracts/): RELEASES=0x.. FLEET=0x.. ATTESTATION=0x.. forge script script/DeployV4.s.sol --rpc-url diana --broadcast
contract DeployV4 is Script {
    address constant FUSD = 0x97143B771D34ddb9130b807b135Ae675A5a963CA; // docs.qorechain.io/dashboard/faucet
    uint256 constant FRESHNESS = 30 minutes; // same as v3
    uint64 constant RECEIPT_WINDOW = 150; // same as v3

    function run() external {
        require(block.chainid == 9800, "Diana only (EVM chain id 9800)");
        uint256 pk = vm.deriveKey(vm.envString("RELAYER_MNEMONIC"), "m/44'/60'/0'/0/", 0);
        ReleaseRegistry releases = ReleaseRegistry(vm.envAddress("RELEASES"));
        FleetRegistry fleet = FleetRegistry(vm.envAddress("FLEET"));
        Attestation attestation = Attestation(vm.envAddress("ATTESTATION"));
        require(releases.rolesLocked(), "roles must be locked");
        vm.startBroadcast(pk);
        HardwareKeyRegistry hw = new HardwareKeyRegistry(fleet);
        MachineWallet wallet = new MachineWallet(IERC20(FUSD), releases, fleet, attestation, hw, FRESHNESS, RECEIPT_WINDOW, 0, 0);
        IncidentFeed feed = new IncidentFeed(releases);
        vm.stopBroadcast();
        console2.log("HardwareKeyRegistry", address(hw));
        console2.log("MachineWallet v4   ", address(wallet));
        console2.log("IncidentFeed       ", address(feed));
    }
}
