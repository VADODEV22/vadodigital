// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Test} from "forge-std/Test.sol";
import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {ERC4626} from "@openzeppelin/contracts/token/ERC20/extensions/ERC4626.sol";
import {IERC4626} from "@openzeppelin/contracts/interfaces/IERC4626.sol";
import {VadoPay} from "../src/VadoPay.sol";
import {VadoSavings} from "../src/VadoSavings.sol";

contract SaveUSDG is ERC20 {
    constructor() ERC20("Mock USDG", "USDG") {}
    function decimals() public pure override returns (uint8) { return 6; }
    function mint(address to, uint256 amount) external { _mint(to, amount); }
}

/// A vault whose share price goes up when USDG is sent straight to it, like interest.
contract MockVault is ERC4626 {
    constructor(IERC20 asset_) ERC4626(asset_) ERC20("Mock vault", "mVLT") {}
}

contract VadoSavingsTest is Test {
    SaveUSDG usdg;
    VadoPay pay;
    MockVault vault;
    VadoSavings save;

    address owner = makeAddr("owner");
    address treasury = makeAddr("treasury");
    address alice = makeAddr("alice");
    address bob = makeAddr("bob");
    address keeper = makeAddr("keeper");

    uint256 constant U = 1e6;

    function setUp() public {
        usdg = new SaveUSDG();
        pay = new VadoPay(IERC20(address(usdg)), owner, treasury, owner, 3 * U, 2 * U);
        vault = new MockVault(IERC20(address(usdg)));
        save = new VadoSavings(IERC4626(address(vault)), pay);
        for (uint256 i; i < 2; i++) {
            address who = i == 0 ? alice : bob;
            usdg.mint(who, 10_000 * U);
            vm.prank(who);
            usdg.approve(address(save), type(uint256).max);
        }
    }

    function _interest(uint256 amount) internal {
        usdg.mint(address(vault), amount);
    }

    function test_depositKeepsTrackOfPrincipalAndShares() public {
        vm.prank(alice);
        save.deposit(500 * U);
        assertEq(save.principalOf(alice), 500 * U);
        assertGt(save.sharesOf(alice), 0);
        assertApproxEqAbs(save.balanceOf(alice), 500 * U, 1);
        assertEq(save.earned(alice), 0);
    }

    function test_harvestTurnsOnlyInterestIntoData() public {
        vm.prank(alice);
        save.deposit(1_000 * U);
        _interest(10 * U);
        uint256 e = save.earned(alice);
        assertApproxEqAbs(e, 10 * U, 2);

        vm.prank(keeper);
        save.harvest(alice);
        assertApproxEqAbs(usdg.balanceOf(treasury), e, 2);
        assertApproxEqAbs(save.balanceOf(alice), 1_000 * U, 2);
        assertEq(save.principalOf(alice), 1_000 * U);
    }

    function test_interestIsSplitFairly() public {
        vm.prank(alice);
        save.deposit(1_000 * U);
        vm.prank(bob);
        save.deposit(3_000 * U);
        _interest(40 * U);
        assertApproxEqAbs(save.earned(alice), 10 * U, 2);
        assertApproxEqAbs(save.earned(bob), 30 * U, 2);
    }

    function test_harvestNeedsTheMinimumTopUp() public {
        vm.prank(alice);
        save.deposit(1_000 * U);
        _interest(1 * U);
        vm.expectRevert(VadoSavings.TooLittleInterest.selector);
        save.harvest(alice);
    }

    function test_saverCanSwitchHarvestOff() public {
        vm.prank(alice);
        save.deposit(1_000 * U);
        _interest(10 * U);
        vm.prank(alice);
        save.setKeepInterest(true);
        vm.prank(keeper);
        vm.expectRevert(VadoSavings.HarvestOff.selector);
        save.harvest(alice);
        vm.prank(alice);
        save.harvest(alice);
    }

    function test_withdrawComesFromDepositFirst() public {
        vm.prank(alice);
        save.deposit(1_000 * U);
        _interest(10 * U);
        vm.prank(alice);
        save.withdraw(400 * U, alice);
        assertEq(usdg.balanceOf(alice), 9_400 * U);
        assertEq(save.principalOf(alice), 600 * U);
        assertApproxEqAbs(save.earned(alice), 10 * U, 2);
    }

    function test_withdrawAllReturnsEverything() public {
        vm.prank(alice);
        save.deposit(1_000 * U);
        _interest(10 * U);
        vm.prank(alice);
        uint256 got = save.withdrawAll(alice);
        assertApproxEqAbs(got, 1_010 * U, 2);
        assertEq(save.sharesOf(alice), 0);
        assertEq(save.principalOf(alice), 0);
    }

    function test_cannotWithdrawSomeoneElsesMoney() public {
        vm.prank(alice);
        save.deposit(1_000 * U);
        vm.prank(bob);
        vm.expectRevert();
        save.withdraw(100 * U, bob);
    }

    function test_rejectsAVaultForAnotherToken() public {
        SaveUSDG other = new SaveUSDG();
        MockVault wrong = new MockVault(IERC20(address(other)));
        vm.expectRevert(VadoSavings.WrongAsset.selector);
        new VadoSavings(IERC4626(address(wrong)), pay);
    }

    function testFuzz_harvestNeverTouchesDeposit(uint96 dep, uint96 gain) public {
        uint256 d = bound(uint256(dep), 10 * U, 5_000 * U);
        uint256 g = bound(uint256(gain), 3 * U, 500 * U);
        vm.prank(alice);
        save.deposit(d);
        _interest(g);
        save.harvest(alice);
        assertGe(save.balanceOf(alice) + 2, d);
    }
}
