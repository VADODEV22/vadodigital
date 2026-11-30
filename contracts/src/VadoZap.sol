// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {Ownable, Ownable2Step} from "@openzeppelin/contracts/access/Ownable2Step.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {VadoPay} from "./VadoPay.sol";

/// @title VadoZap
/// @notice Pay for Vado with a stock token (or any other ERC-20) in one transaction.
///         The token is swapped to USDG on an approved DEX router and the USDG is
///         paid into VadoPay for the user. Vado's treasury only ever receives USDG.
///
///         This contract holds nothing between transactions. It only talks to
///         routers the owner has approved, it checks how much USDG actually
///         arrived, and it refunds any input token the swap did not use.
contract VadoZap is Ownable2Step, ReentrancyGuard {
    using SafeERC20 for IERC20;

    enum Action {
        BuySim, // new eSIM + first balance
        TopUp // add balance
    }

    IERC20 public immutable usdg;
    VadoPay public immutable pay;

    mapping(address => bool) public routerAllowed;

    event RouterSet(address indexed router, bool allowed);
    event Zapped(
        address indexed user,
        address indexed recipient,
        address indexed tokenIn,
        uint256 amountIn,
        uint256 usdgOut,
        uint256 paymentId
    );

    error ZeroAddress();
    error RouterNotAllowed();
    error BadToken();
    error SwapFailed();
    error TooLittleUsdg(uint256 got, uint256 wanted);

    constructor(VadoPay pay_, address owner_, address[] memory routers) Ownable(owner_) {
        if (address(pay_) == address(0)) revert ZeroAddress();
        pay = pay_;
        usdg = pay_.token();
        for (uint256 i; i < routers.length; i++) {
            if (routers[i] == address(0)) revert ZeroAddress();
            routerAllowed[routers[i]] = true;
            emit RouterSet(routers[i], true);
        }
    }

    struct Order {
        IERC20 tokenIn; // token the user pays with
        uint256 amountIn; // how much of it to spend
        address router; // an approved DEX router
        // false: approve the router to pull the tokens (SwapRouter02 style)
        // true:  send the tokens to the router first (Universal Router style)
        bool sendToRouter;
        bytes swapData; // call data for the router; the swap must deliver USDG to this contract
        uint256 minUsdgOut; // revert unless at least this much USDG arrives (slippage guard)
        Action action; // buy an eSIM, or top up
        address recipient; // whose data account is credited; zero means the caller
    }

    function zap(Order calldata o) external nonReentrant returns (uint256 paymentId) {
        if (!routerAllowed[o.router]) revert RouterNotAllowed();
        if (address(o.tokenIn) == address(usdg) || address(o.tokenIn) == address(0)) revert BadToken();
        address recipient = o.recipient == address(0) ? msg.sender : o.recipient;

        o.tokenIn.safeTransferFrom(msg.sender, address(this), o.amountIn);

        uint256 out = _swap(o);
        if (out < o.minUsdgOut) revert TooLittleUsdg(out, o.minUsdgOut);

        paymentId = _pay(o.action, recipient, out);

        // hand back anything the swap left behind
        uint256 leftover = o.tokenIn.balanceOf(address(this));
        if (leftover > 0) o.tokenIn.safeTransfer(msg.sender, leftover);

        emit Zapped(msg.sender, recipient, address(o.tokenIn), o.amountIn, out, paymentId);
    }

    function _swap(Order calldata o) private returns (uint256 out) {
        uint256 usdgBefore = usdg.balanceOf(address(this));
        if (o.sendToRouter) {
            o.tokenIn.safeTransfer(o.router, o.amountIn);
        } else {
            o.tokenIn.forceApprove(o.router, o.amountIn);
        }

        (bool ok, bytes memory ret) = o.router.call(o.swapData);
        if (!ok) {
            if (ret.length == 0) revert SwapFailed();
            assembly {
                revert(add(ret, 32), mload(ret))
            }
        }
        if (!o.sendToRouter) o.tokenIn.forceApprove(o.router, 0);

        out = usdg.balanceOf(address(this)) - usdgBefore;
    }

    function _pay(Action action, address recipient, uint256 out) private returns (uint256 paymentId) {
        usdg.forceApprove(address(pay), out);
        if (action == Action.BuySim) {
            uint256 fee = pay.simFee();
            if (out <= fee) revert TooLittleUsdg(out, fee);
            paymentId = pay.buySimFor(recipient, out - fee);
        } else {
            paymentId = pay.topUpFor(recipient, out, false);
        }
        usdg.forceApprove(address(pay), 0);
    }

    function setRouter(address router, bool allowed) external onlyOwner {
        if (router == address(0)) revert ZeroAddress();
        routerAllowed[router] = allowed;
        emit RouterSet(router, allowed);
    }

    /// @notice Recover tokens sent here by mistake.
    function rescue(IERC20 token_, address to, uint256 amount) external onlyOwner {
        if (to == address(0)) revert ZeroAddress();
        token_.safeTransfer(to, amount);
    }
}
