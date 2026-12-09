// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {VadoPay} from "./VadoPay.sol";

/// @title VadoFamily
/// @notice A family plan. One wallet pays, and the people it adds never run out:
///         when a member's data runs low, Vado tops them up from the payer's wallet.
///
///         - Only the payer adds or removes members, and sets how much each
///           top-up is and the most that can go to each member in 30 days.
///         - The contract never holds money. Each top-up moves straight from
///           the payer's wallet into a Vado top-up for that member.
///         - Only Vado's operator can trigger a top-up, and only within the
///           payer's limits. A member can leave a plan at any time.
///         - The contract has no owner and no settings.
contract VadoFamily is ReentrancyGuard {
    using SafeERC20 for IERC20;

    uint256 public constant WINDOW = 30 days;
    uint256 public constant MAX_MEMBERS = 8;

    VadoPay public immutable pay;
    IERC20 public immutable usdg;

    struct Member {
        uint128 amount; // each top-up
        uint128 cap; // most per 30 days
        uint64 windowStart;
        uint128 spent;
    }

    mapping(address => mapping(address => Member)) public memberOf;
    mapping(address => address[]) internal _members;

    event MemberSet(address indexed payer, address indexed member, uint128 amount, uint128 cap);
    event MemberRemoved(address indexed payer, address indexed member);
    event FamilyTopUp(address indexed payer, address indexed member, uint256 amount, uint256 paymentId);

    error ZeroAddress();
    error NotOperator();
    error NotMember();
    error BadAmount();
    error BadCap();
    error TooMany();
    error CapExceeded();
    error SelfMember();

    constructor(VadoPay pay_) {
        if (address(pay_) == address(0)) revert ZeroAddress();
        pay = pay_;
        usdg = pay_.token();
    }

    // ───────────────────────── payer ─────────────────────────

    /// @notice Add someone to your plan, or change their limits.
    function setMember(address member, uint128 amount, uint128 cap) external {
        if (member == address(0)) revert ZeroAddress();
        if (member == msg.sender) revert SelfMember();
        if (amount < pay.minTopUp()) revert BadAmount();
        if (cap < amount) revert BadCap();
        Member storage m = memberOf[msg.sender][member];
        if (m.amount == 0) {
            if (_members[msg.sender].length >= MAX_MEMBERS) revert TooMany();
            _members[msg.sender].push(member);
        }
        m.amount = amount;
        m.cap = cap;
        emit MemberSet(msg.sender, member, amount, cap);
    }

    /// @notice Take someone off your plan.
    function removeMember(address member) external {
        _remove(msg.sender, member);
    }

    /// @notice A member leaving a plan they were added to.
    function leave(address payer) external {
        _remove(payer, msg.sender);
    }

    // ───────────────────────── operator ─────────────────────────

    /// @notice Top up one member from the payer's wallet, within the payer's limits.
    function topUp(address payer, address member) external nonReentrant returns (uint256 id) {
        if (msg.sender != pay.operator()) revert NotOperator();
        Member storage m = memberOf[payer][member];
        uint128 amount = m.amount;
        if (amount == 0) revert NotMember();
        if (m.windowStart == 0 || block.timestamp >= uint256(m.windowStart) + WINDOW) {
            m.windowStart = uint64(block.timestamp);
            m.spent = 0;
        }
        if (uint256(m.spent) + amount > m.cap) revert CapExceeded();
        m.spent += amount;

        usdg.safeTransferFrom(payer, address(this), amount);
        usdg.forceApprove(address(pay), amount);
        id = pay.topUpFor(member, amount, false);
        emit FamilyTopUp(payer, member, amount, id);
    }

    // ───────────────────────── views ─────────────────────────

    function membersOf(address payer) external view returns (address[] memory) {
        return _members[payer];
    }

    /// @notice How much more can go to a member in the current 30 days.
    function room(address payer, address member) public view returns (uint256) {
        Member memory m = memberOf[payer][member];
        if (m.amount == 0) return 0;
        if (m.windowStart == 0 || block.timestamp >= uint256(m.windowStart) + WINDOW) return m.cap;
        return m.cap - m.spent;
    }

    function _remove(address payer, address member) internal {
        if (memberOf[payer][member].amount == 0) revert NotMember();
        delete memberOf[payer][member];
        address[] storage list = _members[payer];
        for (uint256 i = 0; i < list.length; i++) {
            if (list[i] == member) {
                list[i] = list[list.length - 1];
                list.pop();
                break;
            }
        }
        emit MemberRemoved(payer, member);
    }
}
