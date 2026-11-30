// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Script, console} from "forge-std/Script.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {VadoPay} from "../src/VadoPay.sol";
import {VadoZap} from "../src/VadoZap.sol";

/// Mainnet deploy for Robinhood Chain (4663): VadoPay plus the VadoZap swap helper.
/// Run from the "Deploy to mainnet" GitHub Action, or by hand:
///   forge script script/Deploy.s.sol --rpc-url https://rpc.mainnet.chain.robinhood.com --broadcast --account <keystore>
/// Env: OWNER, TREASURY, OPERATOR, SIM_FEE, MIN_TOP_UP (fees in token units, 6 decimals).
contract Deploy is Script {
    // Checked 2026-11-30 against the explorer and Uniswap's own deployment list.
    address constant USDG = 0x5fc5360D0400a0Fd4f2af552ADD042D716F1d168;
    address constant UNISWAP_SWAP_ROUTER_02 = 0xCaf681a66D020601342297493863E78C959E5cb2;
    address constant UNISWAP_UNIVERSAL_ROUTER = 0x8876789976dEcBfCbBbe364623C63652db8C0904;

    function run() external {
        require(block.chainid == 4663, "mainnet only: wrong network");
        require(USDG.code.length > 0, "USDG not found at expected address");
        require(UNISWAP_SWAP_ROUTER_02.code.length > 0, "SwapRouter02 not found");
        require(UNISWAP_UNIVERSAL_ROUTER.code.length > 0, "UniversalRouter not found");

        address owner = vm.envAddress("OWNER");
        address treasury = vm.envAddress("TREASURY");
        address operator = vm.envAddress("OPERATOR");
        uint256 simFee = vm.envUint("SIM_FEE");
        uint256 minTopUp = vm.envUint("MIN_TOP_UP");

        address[] memory routers = new address[](2);
        routers[0] = UNISWAP_SWAP_ROUTER_02;
        routers[1] = UNISWAP_UNIVERSAL_ROUTER;

        vm.startBroadcast();
        VadoPay pay = new VadoPay(IERC20(USDG), owner, treasury, operator, simFee, minTopUp);
        VadoZap zap = new VadoZap(pay, owner, routers);
        vm.stopBroadcast();

        console.log("VadoPay:", address(pay));
        console.log("VadoZap:", address(zap));
        string memory json = string.concat(
            '{"chainId":4663,"usdg":"', vm.toString(USDG),
            '","vadoPay":"', vm.toString(address(pay)),
            '","vadoZap":"', vm.toString(address(zap)),
            '","owner":"', vm.toString(owner),
            '","treasury":"', vm.toString(treasury), '"}'
        );
        vm.writeFile("deployments/4663.json", json);
    }
}
