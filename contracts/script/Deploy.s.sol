// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Script, console2} from "forge-std/Script.sol";
import {ReleaseRegistry} from "../src/ReleaseRegistry.sol";
import {FleetRegistry} from "../src/FleetRegistry.sol";
import {Attestation} from "../src/Attestation.sol";
import {MachineWallet} from "../src/MachineWallet.sol";
import {IERC20} from "../src/interfaces/IERC20.sol";
import {ClassicalMachineWallet} from "../src/ClassicalMachineWallet.sol";
import {FixChannel} from "../src/FixChannel.sol";

/// Deploys BRONT to QoreChain Diana (EVM chain id 9800).
/// Prerequisite: the deployer has a registered ML-DSA-87 key and an UNSCOPED EVM window
/// (contract creation is refused by a window with allowed targets) — see scripts/src/window.ts.
/// Key: derived from RELAYER_MNEMONIC (.env) at m/44'/60'/0'/0/0, the same path as
/// the QoreChain SDK deriveUnifiedAccount (sdk index.d.ts ~2488). Never printed.
/// Run (from contracts/): forge script script/Deploy.s.sol --rpc-url diana --broadcast
/// Constructors make no precompile calls, so forge's local simulation is valid.
contract Deploy is Script {
    /// fUSD ERC-20 on Diana (docs.qorechain.io/dashboard/faucet; verified on-chain in spike S2/S6)
    address constant FUSD = 0x97143B771D34ddb9130b807b135Ae675A5a963CA;
    uint64 constant CHALLENGE_BLOCKS = 600; // ~13 min at ~1.3 s blocks
    uint256 constant FRESHNESS = 30 minutes; // VPS agents attest every 15 min (change order 1)
    uint64 constant RECEIPT_WINDOW = 150; // ~3 min: short so the reclaim demo (9.2c) fits in the video

    function run() external {
        require(block.chainid == 9800, "Diana only (EVM chain id 9800)");
        string memory mnemonic = vm.envString("RELAYER_MNEMONIC");
        uint256 pk = vm.deriveKey(mnemonic, "m/44'/60'/0'/0/", 0);
        address deployer = vm.addr(pk);
        console2.log("deployer", deployer);

        vm.startBroadcast(pk);
        ReleaseRegistry releases = new ReleaseRegistry();
        FleetRegistry fleet = new FleetRegistry(releases);
        Attestation attestation = new Attestation(releases, fleet, CHALLENGE_BLOCKS);
        MachineWallet wallet = new MachineWallet(IERC20(FUSD), releases, fleet, attestation, FRESHNESS, RECEIPT_WINDOW);
        FixChannel fixes = new FixChannel(releases, fleet);
        // DELIBERATELY WEAK CONTROL for the side-by-side demo: owner = this (classical) deployer key.
        ClassicalMachineWallet weak = new ClassicalMachineWallet(IERC20(FUSD), deployer);
        vm.stopBroadcast();

        console2.log("ReleaseRegistry", address(releases));
        console2.log("FleetRegistry  ", address(fleet));
        console2.log("Attestation    ", address(attestation));
        console2.log("MachineWallet  ", address(wallet));
        console2.log("FixChannel     ", address(fixes));
        console2.log("ClassicalMachineWallet (weak control)", address(weak));
    }
}
