// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {Ownable, Ownable2Step} from "@openzeppelin/contracts/access/Ownable2Step.sol";
import {Pausable} from "@openzeppelin/contracts/utils/Pausable.sol";

/// @title VadoPay
/// @notice Payment rail for Vado data accounts.
///         Every payment moves stablecoin straight from the payer to the treasury
///         and emits one `Payment` event. The backend watches that event and
///         credits the matching eSIM with the supplier.
///
///         The contract never holds user funds. Auto-refill works through a
///         normal ERC-20 allowance plus a cap the user sets here, so the operator
///         key can only ever move a user's money to the treasury, and only up to
///         the cap that user chose.
contract VadoPay is Ownable2Step, Pausable {
    using SafeERC20 for IERC20;

    enum Kind {
        SimPurchase, // new eSIM + first balance
        TopUp, // add balance to own eSIM
        Drop, // add balance to someone else's account (Data Drop)
        AutoRefill // operator-triggered refill inside the user's cap
    }

    struct AutoRefill {
        uint128 amount; // how much each refill pulls
        uint128 windowCap; // max total pulled per 30-day window
        uint128 spentInWindow;
        uint64 windowStart;
    }

    uint256 public constant REFILL_WINDOW = 30 days;

    /// @notice Stablecoin used for payment (USDG).
    IERC20 public immutable token;

    address public treasury;
    address public operator;

    /// @notice One-time fee for issuing an eSIM, in token units.
    uint256 public simFee;
    /// @notice Smallest balance top-up accepted, in token units.
    uint256 public minTopUp;

    uint256 public nextPaymentId = 1;

    mapping(address => AutoRefill) public autoRefill;

    event Payment(
        uint256 indexed id,
        address indexed payer,
        address indexed recipient,
        Kind kind,
        uint256 amount, // balance to credit, before Vado's fee
        uint256 simFeePaid // 0 unless an eSIM was paid for
    );
    event AutoRefillSet(address indexed user, uint256 amount, uint256 windowCap);
    event AutoRefillCancelled(address indexed user);
    event TreasuryChanged(address indexed treasury);
    event OperatorChanged(address indexed operator);
    event SimFeeChanged(uint256 simFee);
    event MinTopUpChanged(uint256 minTopUp);

    error ZeroAddress();
    error BelowMinimum();
    error NotOperator();
    error AutoRefillOff();
    error CapExceeded();
    error BadCap();

    constructor(
        IERC20 token_,
        address owner_,
        address treasury_,
        address operator_,
        uint256 simFee_,
        uint256 minTopUp_
    ) Ownable(owner_) {
        if (address(token_) == address(0) || treasury_ == address(0)) revert ZeroAddress();
        token = token_;
        treasury = treasury_;
        operator = operator_;
        simFee = simFee_;
        minTopUp = minTopUp_;
    }

    // ───────────────────────── user actions ─────────────────────────

    /// @notice Buy an eSIM and load its first balance in one transaction.
    function buySim(uint256 initialTopUp) external whenNotPaused returns (uint256 id) {
        if (initialTopUp < minTopUp) revert BelowMinimum();
        uint256 fee = simFee;
        token.safeTransferFrom(msg.sender, treasury, initialTopUp + fee);
        id = _record(msg.sender, msg.sender, Kind.SimPurchase, initialTopUp, fee);
    }

    /// @notice Buy an eSIM and first balance for another wallet. Used by gifts
    ///         and by the swap helper that lets people pay with other tokens.
    function buySimFor(address recipient, uint256 initialTopUp) external whenNotPaused returns (uint256 id) {
        if (recipient == address(0)) revert ZeroAddress();
        if (initialTopUp < minTopUp) revert BelowMinimum();
        uint256 fee = simFee;
        token.safeTransferFrom(msg.sender, treasury, initialTopUp + fee);
        id = _record(msg.sender, recipient, Kind.SimPurchase, initialTopUp, fee);
    }

    /// @notice Add balance to your own data account.
    function topUp(uint256 amount) external whenNotPaused returns (uint256 id) {
        if (amount < minTopUp) revert BelowMinimum();
        token.safeTransferFrom(msg.sender, treasury, amount);
        id = _record(msg.sender, msg.sender, Kind.TopUp, amount, 0);
    }

    /// @notice Data Drop: fund another wallet's data account.
    /// @param coverSimFee Also pay the eSIM fee, so a recipient who has no
    ///        eSIM yet can claim one without paying anything.
    function topUpFor(address recipient, uint256 amount, bool coverSimFee)
        external
        whenNotPaused
        returns (uint256 id)
    {
        if (recipient == address(0)) revert ZeroAddress();
        if (amount < minTopUp) revert BelowMinimum();
        uint256 fee = coverSimFee ? simFee : 0;
        token.safeTransferFrom(msg.sender, treasury, amount + fee);
        id = _record(msg.sender, recipient, Kind.Drop, amount, fee);
    }

    /// @notice Turn on auto-refill. The user must also approve this contract
    ///         on the token for at least `windowCap`.
    /// @param amount     Pulled each time the account runs low.
    /// @param windowCap  Most that can be pulled in any 30-day window.
    function setAutoRefill(uint128 amount, uint128 windowCap) external {
        if (amount < minTopUp) revert BelowMinimum();
        if (windowCap < amount) revert BadCap();
        AutoRefill storage a = autoRefill[msg.sender];
        a.amount = amount;
        a.windowCap = windowCap;
        emit AutoRefillSet(msg.sender, amount, windowCap);
    }

    function cancelAutoRefill() external {
        delete autoRefill[msg.sender];
        emit AutoRefillCancelled(msg.sender);
    }

    // ───────────────────────── operator ─────────────────────────

    /// @notice Pull one refill for `user`. Funds go to the treasury only.
    function pull(address user) external whenNotPaused returns (uint256 id) {
        if (msg.sender != operator) revert NotOperator();
        AutoRefill storage a = autoRefill[user];
        uint128 amount = a.amount;
        if (amount == 0) revert AutoRefillOff();

        if (a.windowStart == 0 || block.timestamp >= uint256(a.windowStart) + REFILL_WINDOW) {
            a.windowStart = uint64(block.timestamp);
            a.spentInWindow = 0;
        }
        if (uint256(a.spentInWindow) + amount > a.windowCap) revert CapExceeded();
        a.spentInWindow += amount;

        token.safeTransferFrom(user, treasury, amount);
        id = _record(user, user, Kind.AutoRefill, amount, 0);
    }

    /// @notice How much can still be pulled for `user` right now.
    function refillRoom(address user) external view returns (uint256) {
        AutoRefill memory a = autoRefill[user];
        if (a.amount == 0) return 0;
        if (a.windowStart == 0 || block.timestamp >= uint256(a.windowStart) + REFILL_WINDOW) return a.windowCap;
        return a.windowCap - a.spentInWindow;
    }

    // ───────────────────────── owner ─────────────────────────

    function setTreasury(address treasury_) external onlyOwner {
        if (treasury_ == address(0)) revert ZeroAddress();
        treasury = treasury_;
        emit TreasuryChanged(treasury_);
    }

    function setOperator(address operator_) external onlyOwner {
        operator = operator_;
        emit OperatorChanged(operator_);
    }

    function setSimFee(uint256 simFee_) external onlyOwner {
        simFee = simFee_;
        emit SimFeeChanged(simFee_);
    }

    function setMinTopUp(uint256 minTopUp_) external onlyOwner {
        minTopUp = minTopUp_;
        emit MinTopUpChanged(minTopUp_);
    }

    function pause() external onlyOwner {
        _pause();
    }

    function unpause() external onlyOwner {
        _unpause();
    }

    /// @notice Recover tokens sent to this contract by mistake.
    ///         Normal payments never sit here.
    function rescue(IERC20 token_, address to, uint256 amount) external onlyOwner {
        if (to == address(0)) revert ZeroAddress();
        token_.safeTransfer(to, amount);
    }

    // ───────────────────────── internal ─────────────────────────

    function _record(address payer, address recipient, Kind kind, uint256 amount, uint256 fee)
        private
        returns (uint256 id)
    {
        id = nextPaymentId++;
        emit Payment(id, payer, recipient, kind, amount, fee);
    }
}
