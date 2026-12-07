// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Test} from "forge-std/Test.sol";
import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {VadoPay} from "../src/VadoPay.sol";
import {VadoBatch} from "../src/VadoBatch.sol";

contract BatchUSDG is ERC20 {
    constructor() ERC20("Mock USDG", "USDG") {}

    function decimals() public pure override returns (uint8) {
        return 6;
    }

    function mint(address to, uint256 amount) external {
        _mint(to, amount);
    }
}

contract VadoBatchTest is Test {
    BatchUSDG usdg;
    VadoPay pay;
    VadoBatch batch;

    address owner = makeAddr("owner");
    address treasury = makeAddr("treasury");
    address alice = makeAddr("alice");

    uint256 constant U = 1e6;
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
    event BatchSent(address indexed sender, uint256 count, uint256 amountEach, uint256 total);

    function setUp() public {
        usdg = new BatchUSDG();
        pay = new VadoPay(IERC20(address(usdg)), owner, treasury, owner, SIM_FEE, MIN);
        batch = new VadoBatch(pay);
        usdg.mint(alice, 1_000 * U);
        vm.prank(alice);
        usdg.approve(address(batch), type(uint256).max);
    }

    function _people(uint256 n) internal pure returns (address[] memory list) {
        list = new address[](n);
        for (uint256 i; i < n; i++) {
            list[i] = address(uint160(0x1000 + i));
        }
    }

    function test_sendsToEveryone_andHoldsNothing() public {
        address[] memory list = _people(3);
        vm.expectEmit(true, true, true, true, address(pay));
        emit Payment(1, address(batch), list[0], VadoPay.Kind.Drop, 5 * U, SIM_FEE);
        vm.expectEmit(true, false, false, true, address(batch));
        emit BatchSent(alice, 3, 5 * U, 24 * U);

        vm.prank(alice);
        uint256 firstId = batch.sendMany(list, 5 * U, true);

        assertEq(firstId, 1);
        assertEq(usdg.balanceOf(treasury), 24 * U);
        assertEq(usdg.balanceOf(alice), 976 * U);
        assertEq(usdg.balanceOf(address(batch)), 0);
        assertEq(usdg.allowance(address(batch), address(pay)), 0);
    }

    function test_withoutSimFee_chargesDataOnly() public {
        vm.prank(alice);
        batch.sendMany(_people(4), 2 * U, false);
        assertEq(usdg.balanceOf(treasury), 8 * U);
        assertEq(usdg.balanceOf(address(batch)), 0);
    }

    function test_emptyListReverts() public {
        vm.prank(alice);
        vm.expectRevert(VadoBatch.NoRecipients.selector);
        batch.sendMany(new address[](0), 5 * U, true);
    }

    function test_tooManyReverts() public {
        vm.prank(alice);
        vm.expectRevert(VadoBatch.TooManyRecipients.selector);
        batch.sendMany(_people(51), 2 * U, false);
    }

    function test_oneBadRecipient_undoesEverything() public {
        address[] memory list = _people(3);
        list[1] = address(0);
        vm.prank(alice);
        vm.expectRevert(VadoPay.ZeroAddress.selector);
        batch.sendMany(list, 5 * U, true);
        assertEq(usdg.balanceOf(alice), 1_000 * U);
        assertEq(usdg.balanceOf(treasury), 0);
    }

    function test_belowMinimumReverts() public {
        vm.prank(alice);
        vm.expectRevert(VadoPay.BelowMinimum.selector);
        batch.sendMany(_people(2), 1 * U, false);
    }

    function test_pausedPayStopsTheBatch() public {
        vm.prank(owner);
        pay.pause();
        vm.prank(alice);
        vm.expectRevert();
        batch.sendMany(_people(2), 5 * U, true);
        assertEq(usdg.balanceOf(alice), 1_000 * U);
    }

    function test_senderWithoutFundsReverts() public {
        address poor = makeAddr("poor");
        vm.startPrank(poor);
        usdg.approve(address(batch), type(uint256).max);
        vm.expectRevert();
        batch.sendMany(_people(2), 5 * U, true);
        vm.stopPrank();
    }

    function testFuzz_chargesExactly(uint8 count, uint96 each, bool cover) public {
        uint256 n = bound(count, 1, 50);
        uint256 amount = bound(each, MIN, 10 * U);
        uint256 total = (amount + (cover ? SIM_FEE : 0)) * n;
        usdg.mint(alice, total);
        uint256 before = usdg.balanceOf(alice);

        vm.prank(alice);
        batch.sendMany(_people(n), amount, cover);

        assertEq(before - usdg.balanceOf(alice), total);
        assertEq(usdg.balanceOf(treasury), total);
        assertEq(usdg.balanceOf(address(batch)), 0);
    }
}
