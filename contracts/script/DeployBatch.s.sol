// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Script, console} from "forge-std/Script.sol";
import {VadoPay} from "../src/VadoPay.sol";
import {VadoBatch} from "../src/VadoBatch.sol";

/// Deploys the bulk-send helper next to the VadoPay that is already live.
/// Env: VADO_PAY, the address of the deployed VadoPay.
contract DeployBatch is Script {
    function run() external {
        require(block.chainid == 4663, "mainnet only: wrong network");
        address payAddr = vm.envAddress("VADO_PAY");
        require(payAddr.code.length > 0, "VadoPay not found at that address");

        vm.startBroadcast();
        VadoBatch batch = new VadoBatch(VadoPay(payAddr));
        vm.stopBroadcast();

        console.log("VadoBatch:", address(batch));
        vm.writeFile("deployments/4663-batch.json", string.concat('{"vadoBatch":"', vm.toString(address(batch)), '"}'));
    }
}
