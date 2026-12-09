// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Script, console} from "forge-std/Script.sol";
import {VadoPay} from "../src/VadoPay.sol";
import {VadoFamily} from "../src/VadoFamily.sol";

/// Deploys the family plan next to the VadoPay that is already live. Env: VADO_PAY.
contract DeployFamily is Script {
    function run() external {
        require(block.chainid == 4663, "mainnet only: wrong network");
        address payAddr = vm.envAddress("VADO_PAY");
        require(payAddr.code.length > 0, "contract not found");
        vm.startBroadcast();
        VadoFamily f = new VadoFamily(VadoPay(payAddr));
        vm.stopBroadcast();
        console.log("VadoFamily:", address(f));
        vm.writeFile("deployments/4663-family.json", string.concat('{"vadoFamily":"', vm.toString(address(f)), '"}'));
    }
}
