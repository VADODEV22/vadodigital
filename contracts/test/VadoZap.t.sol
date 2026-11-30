// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Test} from "forge-std/Test.sol";
import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {VadoPay} from "../src/VadoPay.sol";
import {VadoZap} from "../src/VadoZap.sol";

contract Token is ERC20 {
    uint8 immutable dec;

    constructor(string memory s, uint8 d) ERC20(s, s) {
        dec = d;
    }

    function decimals() public view override returns (uint8) {
        return dec;
    }

    function mint(address to, uint256 a) external {
        _mint(to, a);
    }
}

/// Fake DEX: swaps tokenIn for USDG at a fixed price, in either router style.
contract MockRouter {
    Token public usdg;
    uint256 public usdgPerToken; // USDG units per 1e18 tokenIn

    constructor(Token usdg_, uint256 price) {
        usdg = usdg_;
        usdgPerToken = price;
    }

    // SwapRouter02 style: pull from caller
    function swapPull(IERC20 tokenIn, uint256 amountIn, address to) external {
        tokenIn.transferFrom(msg.sender, address(this), amountIn);
        usdg.mint(to, amountIn * usdgPerToken / 1e18);
    }

    // Universal Router style: tokens were sent here first
    function swapHeld(IERC20 tokenIn, uint256 amountIn, address to) external {
        require(tokenIn.balanceOf(address(this)) >= amountIn, "not funded");
        usdg.mint(to, amountIn * usdgPerToken / 1e18);
    }

    // uses only half the input
    function swapHalf(IERC20 tokenIn, uint256 amountIn, address to) external {
        tokenIn.transferFrom(msg.sender, address(this), amountIn / 2);
        usdg.mint(to, (amountIn / 2) * usdgPerToken / 1e18);
    }

    function boom() external pure {
        revert("pool is dry");
    }

    function silent() external pure {
        assembly {
            revert(0, 0)
        }
    }
}

contract VadoZapTest is Test {
    Token usdg;
    Token aapl;
    VadoPay pay;
    VadoZap zap;
    MockRouter router;

    address owner = makeAddr("owner");
    address treasury = makeAddr("treasury");
    address alice = makeAddr("alice");
    address bob = makeAddr("bob");

    uint256 constant U = 1e6;
    uint256 constant SIM_FEE = 3 * U;
    uint256 constant PRICE = 200 * U; // 1 AAPL token = 200 USDG

    event Payment(
        uint256 indexed id,
        address indexed payer,
        address indexed recipient,
        VadoPay.Kind kind,
        uint256 amount,
        uint256 simFeePaid
    );

    function setUp() public {
        usdg = new Token("USDG", 6);
        aapl = new Token("AAPL", 18);
        pay = new VadoPay(IERC20(address(usdg)), owner, treasury, owner, SIM_FEE, 2 * U);
        router = new MockRouter(usdg, PRICE);
        address[] memory routers = new address[](1);
        routers[0] = address(router);
        zap = new VadoZap(pay, owner, routers);

        aapl.mint(alice, 10e18);
        vm.prank(alice);
        aapl.approve(address(zap), type(uint256).max);
    }

    function _o(Token tokenIn, uint256 amountIn, address r, bool sendToRouter, bytes memory data, uint256 minOut, VadoZap.Action action, address recipient)
        internal
        pure
        returns (VadoZap.Order memory)
    {
        return VadoZap.Order(IERC20(address(tokenIn)), amountIn, r, sendToRouter, data, minOut, action, recipient);
    }

    function _pull(uint256 amt) internal view returns (bytes memory) {
        return abi.encodeCall(MockRouter.swapPull, (IERC20(address(aapl)), amt, address(zap)));
    }

    function test_buySimWithStock() public {
        uint256 amt = 0.1e18; // 20 USDG worth
        vm.expectEmit(true, true, true, true);
        emit Payment(1, address(zap), alice, VadoPay.Kind.SimPurchase, 17 * U, SIM_FEE);
        vm.prank(alice);
        uint256 id = zap.zap(_o(aapl, amt, address(router), false, _pull(amt), 20 * U, VadoZap.Action.BuySim, address(0)));

        assertEq(id, 1);
        assertEq(usdg.balanceOf(treasury), 20 * U);
        assertEq(aapl.balanceOf(alice), 9.9e18);
        _assertZapEmpty();
    }

    function test_topUpWithStock_forSomeoneElse() public {
        uint256 amt = 0.05e18; // 10 USDG
        vm.expectEmit(true, true, true, true);
        emit Payment(1, address(zap), bob, VadoPay.Kind.Drop, 10 * U, 0);
        vm.prank(alice);
        zap.zap(_o(aapl, amt, address(router), false, _pull(amt), 10 * U, VadoZap.Action.TopUp, bob));
        assertEq(usdg.balanceOf(treasury), 10 * U);
        _assertZapEmpty();
    }

    function test_universalRouterStyle() public {
        uint256 amt = 0.05e18;
        bytes memory data = abi.encodeCall(MockRouter.swapHeld, (IERC20(address(aapl)), amt, address(zap)));
        vm.prank(alice);
        zap.zap(_o(aapl, amt, address(router), true, data, 10 * U, VadoZap.Action.TopUp, address(0)));
        assertEq(usdg.balanceOf(treasury), 10 * U);
        assertEq(aapl.balanceOf(address(router)), amt);
        _assertZapEmpty();
    }

    function test_unusedInputIsRefunded() public {
        uint256 amt = 0.1e18;
        bytes memory data = abi.encodeCall(MockRouter.swapHalf, (IERC20(address(aapl)), amt, address(zap)));
        vm.prank(alice);
        zap.zap(_o(aapl, amt, address(router), false, data, 10 * U, VadoZap.Action.TopUp, address(0)));
        assertEq(aapl.balanceOf(alice), 10e18 - amt / 2, "half came back");
        assertEq(aapl.allowance(address(zap), address(router)), 0, "approval cleared");
        _assertZapEmpty();
    }

    function test_slippageGuard() public {
        uint256 amt = 0.05e18; // yields 10 USDG
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(VadoZap.TooLittleUsdg.selector, 10 * U, 11 * U));
        zap.zap(_o(aapl, amt, address(router), false, _pull(amt), 11 * U, VadoZap.Action.TopUp, address(0)));
        assertEq(aapl.balanceOf(alice), 10e18, "nothing spent on revert");
    }

    function test_swapSendingUsdgElsewhereReverts() public {
        uint256 amt = 0.05e18;
        bytes memory data = abi.encodeCall(MockRouter.swapPull, (IERC20(address(aapl)), amt, bob));
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(VadoZap.TooLittleUsdg.selector, 0, 10 * U));
        zap.zap(_o(aapl, amt, address(router), false, data, 10 * U, VadoZap.Action.TopUp, address(0)));
    }

    function test_buySim_needsMoreThanTheFee() public {
        uint256 amt = 0.015e18; // 3 USDG, exactly the fee
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(VadoZap.TooLittleUsdg.selector, 3 * U, SIM_FEE));
        zap.zap(_o(aapl, amt, address(router), false, _pull(amt), 0, VadoZap.Action.BuySim, address(0)));
    }

    function test_unapprovedRouterReverts() public {
        MockRouter evil = new MockRouter(usdg, PRICE);
        vm.prank(alice);
        vm.expectRevert(VadoZap.RouterNotAllowed.selector);
        zap.zap(_o(aapl, 1e18, address(evil), false, "", 0, VadoZap.Action.TopUp, address(0)));
    }

    function test_usdgAsInputReverts() public {
        vm.prank(alice);
        vm.expectRevert(VadoZap.BadToken.selector);
        zap.zap(_o(usdg, 1, address(router), false, "", 0, VadoZap.Action.TopUp, address(0)));
    }

    function test_routerRevertReasonBubblesUp() public {
        vm.prank(alice);
        vm.expectRevert(bytes("pool is dry"));
        zap.zap(_o(aapl, 1e18, address(router), false, abi.encodeCall(MockRouter.boom, ()), 0, VadoZap.Action.TopUp, address(0)));
        vm.prank(alice);
        vm.expectRevert(VadoZap.SwapFailed.selector);
        zap.zap(_o(aapl, 1e18, address(router), false, abi.encodeCall(MockRouter.silent, ()), 0, VadoZap.Action.TopUp, address(0)));
    }

    function test_onlyOwnerSetsRouters() public {
        vm.prank(alice);
        vm.expectRevert();
        zap.setRouter(address(1), true);
        vm.prank(owner);
        zap.setRouter(address(router), false);
        vm.prank(alice);
        vm.expectRevert(VadoZap.RouterNotAllowed.selector);
        zap.zap(_o(aapl, 1e18, address(router), false, _pull(1e18), 0, VadoZap.Action.TopUp, address(0)));
    }

    function testFuzz_zapNeverKeepsFunds(uint256 amt, bool held) public {
        amt = bound(amt, 0.03e18, 10e18); // at least 6 USDG, so 3 is left after the eSIM fee
        bytes memory data = held
            ? abi.encodeCall(MockRouter.swapHeld, (IERC20(address(aapl)), amt, address(zap)))
            : _pull(amt);
        vm.prank(alice);
        zap.zap(_o(aapl, amt, address(router), held, data, 0, VadoZap.Action.BuySim, address(0)));
        _assertZapEmpty();
        assertEq(usdg.balanceOf(treasury), amt * PRICE / 1e18);
    }

    function _assertZapEmpty() internal view {
        assertEq(usdg.balanceOf(address(zap)), 0, "zap holds USDG");
        assertEq(aapl.balanceOf(address(zap)), 0, "zap holds input token");
        assertEq(usdg.allowance(address(zap), address(pay)), 0, "USDG approval left open");
    }
}
