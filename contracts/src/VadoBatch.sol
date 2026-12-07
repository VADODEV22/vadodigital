// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {VadoPay} from "./VadoPay.sol";

/// @title VadoBatch
/// @notice Send the same amount of data to many wallets in one transaction.
///
///         It takes exactly what the gifts cost from the sender, pays VadoPay
///         once per recipient, and ends the transaction holding nothing. It has
///         no owner, no settings and no way to move funds except into VadoPay.
///         If any single gift fails, the whole transaction is undone.
contract VadoBatch {
    using SafeERC20 for IERC20;

    /// @dev Keeps one transaction well inside a block.
    uint256 public constant MAX_RECIPIENTS = 50;

    IERC20 public immutable usdg;
    VadoPay public immutable pay;

    /// @param sender The wallet that paid. VadoPay records this contract as the
    ///        payer, so this event is how the real sender is known.
    event BatchSent(address indexed sender, uint256 count, uint256 amountEach, uint256 total);

    error ZeroAddress();
    error NoRecipients();
    error TooManyRecipients();

    constructor(VadoPay pay_) {
        if (address(pay_) == address(0)) revert ZeroAddress();
        pay = pay_;
        usdg = pay_.token();
    }

    /// @notice Send `amountEach` of data to every recipient.
    /// @param coverSimFee Also pay each recipient's eSIM fee.
    /// @return firstId The payment id of the first gift. The rest follow in order.
    function sendMany(address[] calldata recipients, uint256 amountEach, bool coverSimFee)
        external
        returns (uint256 firstId)
    {
        uint256 n = recipients.length;
        if (n == 0) revert NoRecipients();
        if (n > MAX_RECIPIENTS) revert TooManyRecipients();

        uint256 total = (amountEach + (coverSimFee ? pay.simFee() : 0)) * n;
        usdg.safeTransferFrom(msg.sender, address(this), total);
        usdg.forceApprove(address(pay), total);

        for (uint256 i; i < n; i++) {
            uint256 id = pay.topUpFor(recipients[i], amountEach, coverSimFee);
            if (i == 0) firstId = id;
        }
        emit BatchSent(msg.sender, n, amountEach, total);
    }
}
