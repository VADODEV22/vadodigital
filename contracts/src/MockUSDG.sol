// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";

/// @notice Stand-in for USDG on testnet only. Anyone can mint, so it has no value.
contract MockUSDG is ERC20 {
    constructor() ERC20("Test Global Dollar", "tUSDG") {}

    function decimals() public pure override returns (uint8) {
        return 6;
    }

    /// @notice Free test money. Capped per call so the numbers stay sane.
    function mint(address to, uint256 amount) external {
        require(amount <= 10_000e6, "max 10,000 per mint");
        _mint(to, amount);
    }
}
