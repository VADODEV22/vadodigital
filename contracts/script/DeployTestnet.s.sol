// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Script, console} from "forge-std/Script.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {VadoPay} from "../src/VadoPay.sol";
import {MockUSDG} from "../src/MockUSDG.sol";

/// Deploys a test token and VadoPay to Robinhood Chain Testnet (46630).
/// The deployer becomes owner, treasury and operator, and gets 1,000 test USDG.
///
///   forge script script/DeployTestnet.s.sol \
///     --rpc-url https://rpc.testnet.chain.robinhood.com --broadcast --account deployer
contract DeployTestnet is Script {
    function run() external {
        require(block.chainid == 46630, "testnet only: wrong network");

        vm.startBroadcast();
        (, address deployer,) = vm.readCallers();
        MockUSDG usdg = new MockUSDG();
        VadoPay pay = new VadoPay(IERC20(address(usdg)), deployer, deployer, deployer, 3e6, 2e6);
        usdg.mint(deployer, 1_000e6);
        vm.stopBroadcast();

        console.log("Test USDG:", address(usdg));
        console.log("VadoPay:  ", address(pay));
        console.log("Deployer: ", deployer);
    }
}
