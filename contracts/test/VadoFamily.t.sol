// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Test} from "forge-std/Test.sol";
import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {VadoPay} from "../src/VadoPay.sol";
import {VadoFamily} from "../src/VadoFamily.sol";

contract FamUSDG is ERC20 {
    constructor() ERC20("Mock USDG", "USDG") {}
    function decimals() public pure override returns (uint8) { return 6; }
    function mint(address to, uint256 amount) external { _mint(to, amount); }
}

contract VadoFamilyTest is Test {
    FamUSDG usdg;
    VadoPay pay;
    VadoFamily fam;
    address owner = makeAddr("owner");
    address operator = makeAddr("operator");
    address treasury = makeAddr("treasury");
    address mom = makeAddr("mom");
    address kid = makeAddr("kid");
    address kid2 = makeAddr("kid2");
    uint256 constant U = 1e6;

    function setUp() public {
        usdg = new FamUSDG();
        pay = new VadoPay(IERC20(address(usdg)), owner, treasury, operator, 3 * U, 2 * U);
        fam = new VadoFamily(pay);
        usdg.mint(mom, 1_000 * U);
        vm.prank(mom);
        usdg.approve(address(fam), type(uint256).max);
    }

    function _add(address who, uint128 amount, uint128 cap) internal {
        vm.prank(mom);
        fam.setMember(who, amount, cap);
    }

    function test_topUpMovesMoneyFromPayerToTreasury() public {
        _add(kid, uint128(5 * U), uint128(20 * U));
        vm.prank(operator);
        fam.topUp(mom, kid);
        assertEq(usdg.balanceOf(mom), 995 * U);
        assertEq(usdg.balanceOf(treasury), 5 * U);
        assertEq(usdg.balanceOf(address(fam)), 0);
        assertEq(fam.room(mom, kid), 15 * U);
    }

    function test_onlyOperatorCanTopUp() public {
        _add(kid, uint128(5 * U), uint128(20 * U));
        vm.prank(kid);
        vm.expectRevert(VadoFamily.NotOperator.selector);
        fam.topUp(mom, kid);
    }

    function test_capStopsTopUpsUntilWindowResets() public {
        _add(kid, uint128(5 * U), uint128(10 * U));
        vm.startPrank(operator);
        fam.topUp(mom, kid);
        fam.topUp(mom, kid);
        vm.expectRevert(VadoFamily.CapExceeded.selector);
        fam.topUp(mom, kid);
        vm.warp(block.timestamp + 30 days);
        fam.topUp(mom, kid);
        vm.stopPrank();
        assertEq(usdg.balanceOf(treasury), 15 * U);
    }

    function test_cannotTopUpSomeoneNotOnThePlan() public {
        vm.prank(operator);
        vm.expectRevert(VadoFamily.NotMember.selector);
        fam.topUp(mom, kid);
    }

    function test_amountMustMeetMinimumAndCapCoverIt() public {
        vm.startPrank(mom);
        vm.expectRevert(VadoFamily.BadAmount.selector);
        fam.setMember(kid, uint128(1 * U), uint128(10 * U));
        vm.expectRevert(VadoFamily.BadCap.selector);
        fam.setMember(kid, uint128(5 * U), uint128(4 * U));
        vm.expectRevert(VadoFamily.SelfMember.selector);
        fam.setMember(mom, uint128(5 * U), uint128(10 * U));
        vm.stopPrank();
    }

    function test_listAndRemove() public {
        _add(kid, uint128(5 * U), uint128(10 * U));
        _add(kid2, uint128(5 * U), uint128(10 * U));
        _add(kid, uint128(6 * U), uint128(12 * U)); // update, not a second entry
        assertEq(fam.membersOf(mom).length, 2);
        vm.prank(mom);
        fam.removeMember(kid);
        address[] memory left = fam.membersOf(mom);
        assertEq(left.length, 1);
        assertEq(left[0], kid2);
        vm.prank(operator);
        vm.expectRevert(VadoFamily.NotMember.selector);
        fam.topUp(mom, kid);
    }

    function test_memberCanLeave() public {
        _add(kid, uint128(5 * U), uint128(10 * U));
        vm.prank(kid);
        fam.leave(mom);
        assertEq(fam.membersOf(mom).length, 0);
    }

    function test_maxMembers() public {
        for (uint256 i; i < 8; i++) _add(address(uint160(1000 + i)), uint128(5 * U), uint128(10 * U));
        vm.prank(mom);
        vm.expectRevert(VadoFamily.TooMany.selector);
        fam.setMember(address(9999), uint128(5 * U), uint128(10 * U));
    }

    function test_payerWithoutFundsFailsCleanly() public {
        _add(kid, uint128(5 * U), uint128(10 * U));
        vm.prank(mom);
        usdg.approve(address(fam), 0);
        vm.prank(operator);
        vm.expectRevert();
        fam.topUp(mom, kid);
        assertEq(fam.room(mom, kid), 10 * U);
    }

    function testFuzz_neverPullsMoreThanCap(uint8 tries, uint128 amount) public {
        amount = uint128(bound(amount, 2 * U, 50 * U));
        _add(kid, amount, amount * 3);
        uint256 ok;
        for (uint256 i; i < tries % 10; i++) {
            vm.prank(operator);
            try fam.topUp(mom, kid) { ok++; } catch {}
        }
        assertLe(ok * amount, uint256(amount) * 3);
    }
}
