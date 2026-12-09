// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Script, console} from "forge-std/Script.sol";
import {IERC4626} from "@openzeppelin/contracts/interfaces/IERC4626.sol";
import {VadoPay} from "../src/VadoPay.sol";
import {VadoSavings} from "../src/VadoSavings.sol";

/// Deploys savings next to the VadoPay that is already live.
/// Env: VADO_PAY, and SAVINGS_VAULT (the Morpho USDG vault).
contract DeploySavings is Script {
    function run() external {
        require(block.chainid == 4663, "mainnet only: wrong network");
        address payAddr = vm.envAddress("VADO_PAY");
        address vaultAddr = vm.envAddress("SAVINGS_VAULT");
        require(payAddr.code.length > 0 && vaultAddr.code.length > 0, "contract not found");

        vm.startBroadcast();
        VadoSavings s = new VadoSavings(IERC4626(vaultAddr), VadoPay(payAddr));
        vm.stopBroadcast();

        console.log("VadoSavings:", address(s));
        vm.writeFile("deployments/4663-savings.json", string.concat('{"vadoSavings":"', vm.toString(address(s)), '","vault":"', vm.toString(vaultAddr), '"}'));
    }
}
