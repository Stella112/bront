// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Test} from "forge-std/Test.sol";

/// LIVE checks against the BRONT contracts DEPLOYED on Diana (deployments/diana.json), via vm.rpc eth_call.
/// Proves the on-chain state that P2 setup created with real ML-DSA-87 signatures (each registration tx
/// passed pqcVerify on-chain; hashes in DEPLOYMENTS.md).
/// Run: BRONT_LIVE=1 forge test --match-path "test/live/*" -vv
contract LiveDeploymentTest is Test {
    string dep;

    function setUp() public {
        dep = vm.readFile("../deployments/diana.json");
    }

    function _call(address to, bytes memory data) internal returns (bytes memory) {
        string memory params = string.concat('[{"to":"', vm.toString(to), '","data":"', vm.toString(data), '"},"latest"]');
        return vm.rpc("diana", "eth_call", params);
    }

    function test_live_rolesLockedWithRegisteredKeys() public {
        if (!vm.envOr("BRONT_LIVE", false)) vm.skip(true);
        address releases = vm.parseJsonAddress(dep, ".contracts.ReleaseRegistry");
        assertTrue(abi.decode(_call(releases, abi.encodeWithSignature("rolesLocked()")), (bool)), "rolesLocked");
        string[3] memory names = ["maker", "auditor", "operator"];
        for (uint256 i = 0; i < 3; i++) {
            bytes32 onChain = abi.decode(_call(releases, abi.encodeWithSignature("roleKeyHash(uint256)", i)), (bytes32));
            assertEq(onChain, vm.parseJsonBytes32(dep, string.concat(".keyHashes.", names[i])), names[i]);
        }
    }

    function test_live_robotsRegisteredAndFunded() public {
        if (!vm.envOr("BRONT_LIVE", false)) vm.skip(true);
        address fleet = vm.parseJsonAddress(dep, ".contracts.FleetRegistry");
        address wallet = vm.parseJsonAddress(dep, ".contracts.MachineWallet");
        string[3] memory robots = ["robot-1", "robot-2", "robot-3"];
        for (uint256 i = 0; i < 3; i++) {
            bytes32 id = vm.parseJsonBytes32(dep, string.concat(".machines.", robots[i]));
            (bytes32 deviceClass, bytes32 keyHash,, bool registered,) = abi.decode(
                _call(fleet, abi.encodeWithSignature("getMachine(bytes32)", id)), (bytes32, bytes32, bytes32, bool, bool)
            );
            deviceClass;
            assertTrue(registered, robots[i]);
            assertEq(keyHash, vm.parseJsonBytes32(dep, string.concat(".keyHashes.", robots[i])), "machine key");
            uint256 bal = abi.decode(_call(wallet, abi.encodeWithSignature("balanceOf(bytes32)", id)), (uint256));
            assertGt(bal, 0, "funded");
        }
    }
}
