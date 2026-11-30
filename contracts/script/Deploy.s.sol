// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Script, console} from "forge-std/Script.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {VadoPay} from "../src/VadoPay.sol";

/// Mainnet deploy (Robinhood Chain, 4663). For testing use DeployTestnet.s.sol.
/// Usage:
///   forge script script/Deploy.s.sol --rpc-url $RPC_URL --broadcast --account <keystore-name>
/// Required env: USDG, OWNER, TREASURY, OPERATOR, SIM_FEE, MIN_TOP_UP
/// SIM_FEE and MIN_TOP_UP are in token units (6 decimals: 3 USDG = 3000000).
contract Deploy is Script {
    function run() external {
        require(block.chainid == 4663, "mainnet only: wrong network");
        address usdg = vm.envAddress("USDG");
        address owner = vm.envAddress("OWNER");
        address treasury = vm.envAddress("TREASURY");
        address operator = vm.envAddress("OPERATOR");
        uint256 simFee = vm.envUint("SIM_FEE");
        uint256 minTopUp = vm.envUint("MIN_TOP_UP");

        vm.startBroadcast();
        VadoPay pay = new VadoPay(IERC20(usdg), owner, treasury, operator, simFee, minTopUp);
        vm.stopBroadcast();

        console.log("VadoPay deployed at", address(pay));
    }
}
