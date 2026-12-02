// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Script, console2} from "forge-std/Script.sol";
import {ReleaseRegistry} from "../src/ReleaseRegistry.sol";
import {FleetRegistry} from "../src/FleetRegistry.sol";
import {Attestation} from "../src/Attestation.sol";
import {MachineWallet} from "../src/MachineWallet.sol";
import {HardwareKeyRegistry} from "../src/HardwareKeyRegistry.sol";
import {IERC20} from "../src/interfaces/IERC20.sol";

/// v6 (2 Dec 2026): MachineWallet v6 only — v5 + withdraw needs the machine AND the operator (ML-DSA-87) — wired to the LIVE
/// ReleaseRegistry / FleetRegistry / Attestation / HardwareKeyRegistry (unchanged). The v5 MachineWallet stays
/// on-chain as history (deployments/diana.json "previous").
/// Prerequisite: an UNSCOPED EVM window (contract creation). Key: RELAYER_MNEMONIC index 0 (never printed).
/// Run (from contracts/): RELEASES=0x.. FLEET=0x.. ATTESTATION=0x.. HWKEYS=0x.. forge script script/DeployV6.s.sol --rpc-url diana --broadcast
contract DeployV6 is Script {
    address constant FUSD = 0x97143B771D34ddb9130b807b135Ae675A5a963CA; // docs.qorechain.io/dashboard/faucet
    uint256 constant FRESHNESS = 30 minutes; // same as v5
    uint64 constant RECEIPT_WINDOW = 150; // same as v5 (~3.6 min at ~1.46 s/block, measured 2 Dec 2026)
    uint64 constant DISPUTE_WINDOW = 120; // ~3 min: short for the demo; a production value would be hours
    uint32 constant MAX_PAYMENTS_PER_HOUR = 30; // agents pay every 10-15 min; 30/h leaves room for demos

    function run() external {
        require(block.chainid == 9800, "Diana only (EVM chain id 9800)");
        uint256 pk = vm.deriveKey(vm.envString("RELAYER_MNEMONIC"), "m/44'/60'/0'/0/", 0);
        ReleaseRegistry releases = ReleaseRegistry(vm.envAddress("RELEASES"));
        FleetRegistry fleet = FleetRegistry(vm.envAddress("FLEET"));
        Attestation attestation = Attestation(vm.envAddress("ATTESTATION"));
        HardwareKeyRegistry hw = HardwareKeyRegistry(vm.envAddress("HWKEYS"));
        require(releases.rolesLocked(), "roles must be locked");
        vm.startBroadcast(pk);
        MachineWallet wallet = new MachineWallet(
            IERC20(FUSD), releases, fleet, attestation, hw, FRESHNESS, RECEIPT_WINDOW, DISPUTE_WINDOW, MAX_PAYMENTS_PER_HOUR
        );
        vm.stopBroadcast();
        console2.log("MachineWallet v6   ", address(wallet));
    }
}
