// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {IERC4626} from "@openzeppelin/contracts/interfaces/IERC4626.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {VadoPay} from "./VadoPay.sol";

/// @title VadoSavings
/// @notice Savings that pay for data. You deposit USDG, it is lent out through a
///         Morpho vault, and the interest turns into data on your own eSIM.
///
///         - Your deposit is yours. Only you can withdraw it, at any time,
///           as far as the vault has liquidity.
///         - `harvest` only ever moves your interest, never your deposit, and
///           only into a Vado top-up for your own wallet. Anyone may call it,
///           so a scheduled job can do it for you; you can switch that off.
///         - The contract has no owner and no settings.
contract VadoSavings is ReentrancyGuard {
    using SafeERC20 for IERC20;

    IERC4626 public immutable vault;
    IERC20 public immutable usdg;
    VadoPay public immutable pay;

    /// Vault shares held for each saver.
    mapping(address => uint256) public sharesOf;
    /// What each saver has put in and not taken out, in USDG units.
    mapping(address => uint256) public principalOf;
    /// Savers who would rather keep their interest than have it turned into data.
    mapping(address => bool) public keepInterest;

    event Deposited(address indexed saver, uint256 assets, uint256 shares);
    event Withdrawn(address indexed saver, address to, uint256 assets, uint256 shares);
    event Harvested(address indexed saver, uint256 assets, uint256 shares, uint256 paymentId);
    event KeepInterestSet(address indexed saver, bool keep);

    error ZeroAddress();
    error ZeroAmount();
    error WrongAsset();
    error TooLittleInterest();
    error HarvestOff();
    error NotEnough();

    constructor(IERC4626 vault_, VadoPay pay_) {
        if (address(vault_) == address(0) || address(pay_) == address(0)) revert ZeroAddress();
        if (vault_.asset() != address(pay_.token())) revert WrongAsset();
        vault = vault_;
        pay = pay_;
        usdg = pay_.token();
    }

    /// The saver's balance right now, deposit plus interest.
    function balanceOf(address saver) public view returns (uint256) {
        return vault.previewRedeem(sharesOf[saver]);
    }

    /// Interest waiting to be turned into data.
    function earned(address saver) public view returns (uint256) {
        uint256 bal = balanceOf(saver);
        uint256 p = principalOf[saver];
        return bal > p ? bal - p : 0;
    }

    function deposit(uint256 assets) external nonReentrant returns (uint256 shares) {
        if (assets == 0) revert ZeroAmount();
        usdg.safeTransferFrom(msg.sender, address(this), assets);
        usdg.forceApprove(address(vault), assets);
        shares = vault.deposit(assets, address(this));
        sharesOf[msg.sender] += shares;
        principalOf[msg.sender] += assets;
        emit Deposited(msg.sender, assets, shares);
    }

    /// Take out `assets` USDG. Comes out of the deposit first, so interest stays to become data.
    function withdraw(uint256 assets, address to) public nonReentrant returns (uint256 shares) {
        if (assets == 0) revert ZeroAmount();
        if (to == address(0)) revert ZeroAddress();
        shares = vault.withdraw(assets, to, address(this));
        if (shares > sharesOf[msg.sender]) revert NotEnough();
        sharesOf[msg.sender] -= shares;
        uint256 p = principalOf[msg.sender];
        principalOf[msg.sender] = p > assets ? p - assets : 0;
        emit Withdrawn(msg.sender, to, assets, shares);
    }

    /// Take out everything, deposit and interest.
    function withdrawAll(address to) external nonReentrant returns (uint256 assets) {
        if (to == address(0)) revert ZeroAddress();
        uint256 shares = sharesOf[msg.sender];
        if (shares == 0) revert ZeroAmount();
        sharesOf[msg.sender] = 0;
        principalOf[msg.sender] = 0;
        assets = vault.redeem(shares, to, address(this));
        emit Withdrawn(msg.sender, to, assets, shares);
    }

    function setKeepInterest(bool keep) external {
        keepInterest[msg.sender] = keep;
        emit KeepInterestSet(msg.sender, keep);
    }

    /// Turn a saver's interest into data on their own eSIM.
    function harvest(address saver) external nonReentrant returns (uint256 paymentId) {
        if (keepInterest[saver] && msg.sender != saver) revert HarvestOff();
        uint256 assets = earned(saver);
        if (assets == 0 || assets < pay.minTopUp()) revert TooLittleInterest();
        uint256 shares = vault.withdraw(assets, address(this), address(this));
        if (shares > sharesOf[saver]) revert NotEnough();
        sharesOf[saver] -= shares;
        usdg.forceApprove(address(pay), assets);
        paymentId = pay.topUpFor(saver, assets, false);
        emit Harvested(saver, assets, shares, paymentId);
    }
}
