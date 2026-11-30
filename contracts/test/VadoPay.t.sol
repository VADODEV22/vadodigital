// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Test} from "forge-std/Test.sol";
import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {Pausable} from "@openzeppelin/contracts/utils/Pausable.sol";
import {VadoPay} from "../src/VadoPay.sol";

contract MockUSDG is ERC20 {
    constructor() ERC20("Mock USDG", "USDG") {}

    function decimals() public pure override returns (uint8) {
        return 6;
    }

    function mint(address to, uint256 amount) external {
        _mint(to, amount);
    }
}

contract VadoPayTest is Test {
    MockUSDG usdg;
    VadoPay pay;

    address owner = makeAddr("owner");
    address treasury = makeAddr("treasury");
    address operator = makeAddr("operator");
    address alice = makeAddr("alice");
    address bob = makeAddr("bob");

    uint256 constant U = 1e6; // 1 USDG
    uint256 constant SIM_FEE = 3 * U;
    uint256 constant MIN = 2 * U;

    event Payment(
        uint256 indexed id,
        address indexed payer,
        address indexed recipient,
        VadoPay.Kind kind,
        uint256 amount,
        uint256 simFeePaid
    );

    function setUp() public {
        usdg = new MockUSDG();
        pay = new VadoPay(IERC20(address(usdg)), owner, treasury, operator, SIM_FEE, MIN);
        usdg.mint(alice, 1000 * U);
        vm.prank(alice);
        usdg.approve(address(pay), type(uint256).max);
    }

    // ── buySim / topUp ──

    function test_buySim_movesFeePlusTopUpToTreasury() public {
        vm.expectEmit(true, true, true, true);
        emit Payment(1, alice, alice, VadoPay.Kind.SimPurchase, 10 * U, SIM_FEE);
        vm.prank(alice);
        uint256 id = pay.buySim(10 * U);

        assertEq(id, 1);
        assertEq(usdg.balanceOf(treasury), 13 * U);
        assertEq(usdg.balanceOf(alice), 987 * U);
        assertEq(usdg.balanceOf(address(pay)), 0, "contract must never hold funds");
    }

    function test_topUp_incrementsIds() public {
        vm.startPrank(alice);
        assertEq(pay.topUp(5 * U), 1);
        assertEq(pay.topUp(5 * U), 2);
        vm.stopPrank();
        assertEq(usdg.balanceOf(treasury), 10 * U);
    }

    function test_topUp_belowMinimumReverts() public {
        vm.prank(alice);
        vm.expectRevert(VadoPay.BelowMinimum.selector);
        pay.topUp(MIN - 1);
    }

    function test_buySim_belowMinimumReverts() public {
        vm.prank(alice);
        vm.expectRevert(VadoPay.BelowMinimum.selector);
        pay.buySim(MIN - 1);
    }

    function test_buySimFor_creditsRecipient() public {
        vm.expectEmit(true, true, true, true);
        emit Payment(1, alice, bob, VadoPay.Kind.SimPurchase, 10 * U, SIM_FEE);
        vm.prank(alice);
        pay.buySimFor(bob, 10 * U);
        assertEq(usdg.balanceOf(treasury), 13 * U);
    }

    function test_buySimFor_zeroRecipientReverts() public {
        vm.prank(alice);
        vm.expectRevert(VadoPay.ZeroAddress.selector);
        pay.buySimFor(address(0), 10 * U);
    }

    // ── Data Drops ──

    function test_drop_withSimFee() public {
        vm.expectEmit(true, true, true, true);
        emit Payment(1, alice, bob, VadoPay.Kind.Drop, 5 * U, SIM_FEE);
        vm.prank(alice);
        pay.topUpFor(bob, 5 * U, true);
        assertEq(usdg.balanceOf(treasury), 8 * U);
    }

    function test_drop_withoutSimFee() public {
        vm.expectEmit(true, true, true, true);
        emit Payment(1, alice, bob, VadoPay.Kind.Drop, 5 * U, 0);
        vm.prank(alice);
        pay.topUpFor(bob, 5 * U, false);
        assertEq(usdg.balanceOf(treasury), 5 * U);
    }

    function test_drop_toZeroAddressReverts() public {
        vm.prank(alice);
        vm.expectRevert(VadoPay.ZeroAddress.selector);
        pay.topUpFor(address(0), 5 * U, false);
    }

    // ── auto-refill ──

    function _enable(uint128 amount, uint128 cap) internal {
        vm.prank(alice);
        pay.setAutoRefill(amount, cap);
    }

    function test_pull_works() public {
        _enable(uint128(5 * U), uint128(20 * U));
        vm.expectEmit(true, true, true, true);
        emit Payment(1, alice, alice, VadoPay.Kind.AutoRefill, 5 * U, 0);
        vm.prank(operator);
        pay.pull(alice);
        assertEq(usdg.balanceOf(treasury), 5 * U);
        assertEq(pay.refillRoom(alice), 15 * U);
    }

    function test_pull_onlyOperator() public {
        _enable(uint128(5 * U), uint128(20 * U));
        vm.prank(bob);
        vm.expectRevert(VadoPay.NotOperator.selector);
        pay.pull(alice);
        vm.prank(owner);
        vm.expectRevert(VadoPay.NotOperator.selector);
        pay.pull(alice);
    }

    function test_pull_revertsWhenOff() public {
        vm.prank(operator);
        vm.expectRevert(VadoPay.AutoRefillOff.selector);
        pay.pull(alice);
    }

    function test_pull_capEnforcedThenResetsAfterWindow() public {
        _enable(uint128(5 * U), uint128(12 * U));
        vm.startPrank(operator);
        pay.pull(alice);
        pay.pull(alice);
        vm.expectRevert(VadoPay.CapExceeded.selector);
        pay.pull(alice); // third would make 15 > 12
        vm.stopPrank();
        assertEq(usdg.balanceOf(treasury), 10 * U);
        assertEq(pay.refillRoom(alice), 2 * U);

        vm.warp(block.timestamp + 30 days);
        assertEq(pay.refillRoom(alice), 12 * U);
        vm.prank(operator);
        pay.pull(alice);
        assertEq(usdg.balanceOf(treasury), 15 * U);
    }

    function test_pull_windowDoesNotResetEarly() public {
        _enable(uint128(5 * U), uint128(5 * U));
        vm.prank(operator);
        pay.pull(alice);
        vm.warp(block.timestamp + 30 days - 1);
        vm.prank(operator);
        vm.expectRevert(VadoPay.CapExceeded.selector);
        pay.pull(alice);
    }

    function test_cancel_stopsPulls() public {
        _enable(uint128(5 * U), uint128(20 * U));
        vm.prank(alice);
        pay.cancelAutoRefill();
        vm.prank(operator);
        vm.expectRevert(VadoPay.AutoRefillOff.selector);
        pay.pull(alice);
        assertEq(pay.refillRoom(alice), 0);
    }

    function test_changingSettingsKeepsWindowSpend() public {
        _enable(uint128(5 * U), uint128(10 * U));
        vm.prank(operator);
        pay.pull(alice);
        // re-setting the same cap must not hand the operator a fresh allowance
        _enable(uint128(5 * U), uint128(10 * U));
        assertEq(pay.refillRoom(alice), 5 * U);
    }

    function test_pull_failsWithoutTokenAllowance() public {
        usdg.mint(bob, 100 * U);
        vm.prank(bob);
        pay.setAutoRefill(uint128(5 * U), uint128(20 * U));
        vm.prank(operator);
        vm.expectRevert();
        pay.pull(bob);
        assertEq(pay.refillRoom(bob), 20 * U, "failed pull must not consume cap");
    }

    function test_setAutoRefill_validation() public {
        vm.startPrank(alice);
        vm.expectRevert(VadoPay.BelowMinimum.selector);
        pay.setAutoRefill(uint128(MIN - 1), uint128(20 * U));
        vm.expectRevert(VadoPay.BadCap.selector);
        pay.setAutoRefill(uint128(5 * U), uint128(4 * U));
        vm.stopPrank();
    }

    function testFuzz_pullsNeverExceedCap(uint128 amount, uint128 cap, uint8 tries) public {
        amount = uint128(bound(amount, MIN, 50 * U));
        cap = uint128(bound(cap, amount, 400 * U));
        _enable(amount, cap);
        vm.startPrank(operator);
        for (uint256 i; i < tries; i++) {
            try pay.pull(alice) {} catch {}
        }
        vm.stopPrank();
        assertLe(usdg.balanceOf(treasury), cap);
    }

    // ── admin ──

    function test_pause_blocksPayments() public {
        vm.prank(owner);
        pay.pause();
        vm.prank(alice);
        vm.expectRevert(Pausable.EnforcedPause.selector);
        pay.topUp(5 * U);
        _enable(uint128(5 * U), uint128(20 * U));
        vm.prank(operator);
        vm.expectRevert(Pausable.EnforcedPause.selector);
        pay.pull(alice);
    }

    function test_cancelWorksWhilePaused() public {
        _enable(uint128(5 * U), uint128(20 * U));
        vm.prank(owner);
        pay.pause();
        vm.prank(alice);
        pay.cancelAutoRefill();
        assertEq(pay.refillRoom(alice), 0);
    }

    function test_onlyOwnerSetters() public {
        vm.startPrank(alice);
        vm.expectRevert(abi.encodeWithSelector(Ownable.OwnableUnauthorizedAccount.selector, alice));
        pay.setTreasury(alice);
        vm.expectRevert(abi.encodeWithSelector(Ownable.OwnableUnauthorizedAccount.selector, alice));
        pay.setOperator(alice);
        vm.expectRevert(abi.encodeWithSelector(Ownable.OwnableUnauthorizedAccount.selector, alice));
        pay.setSimFee(0);
        vm.expectRevert(abi.encodeWithSelector(Ownable.OwnableUnauthorizedAccount.selector, alice));
        pay.pause();
        vm.stopPrank();
    }

    function test_setTreasury_redirectsFunds() public {
        address t2 = makeAddr("t2");
        vm.prank(owner);
        pay.setTreasury(t2);
        vm.prank(alice);
        pay.topUp(5 * U);
        assertEq(usdg.balanceOf(t2), 5 * U);
        assertEq(usdg.balanceOf(treasury), 0);
    }

    function test_setTreasury_zeroReverts() public {
        vm.prank(owner);
        vm.expectRevert(VadoPay.ZeroAddress.selector);
        pay.setTreasury(address(0));
    }

    function test_rescue() public {
        usdg.mint(address(pay), 7 * U);
        vm.prank(owner);
        pay.rescue(IERC20(address(usdg)), treasury, 7 * U);
        assertEq(usdg.balanceOf(treasury), 7 * U);
    }
}
