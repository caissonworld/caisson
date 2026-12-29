// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";

/// @title CaissonToken
/// @notice The plain ERC-20 of a standard CAISSON launch: fixed 1,000,000,000 supply (18 decimals), all minted
///         once to the launcher, which places it in the coin's locked Uniswap v4 position. No owner, no mint, no
///         pause, no blacklist and no transfer tax (the trade tax is taken by the hook in the quote asset).
contract CaissonToken is ERC20 {
    /// @notice Total supply, minted once in the constructor.
    uint256 public constant TOTAL_SUPPLY = 1_000_000_000e18;

    /// @notice The launcher that received the whole supply.
    address public immutable launcher;

    /// @notice Launch metadata (image, description) chosen by the creator; never changes.
    string public metadataURI;

    constructor(string memory name_, string memory symbol_, string memory metadataURI_, address launcher_)
        ERC20(name_, symbol_)
    {
        launcher = launcher_;
        metadataURI = metadataURI_;
        _mint(launcher_, TOTAL_SUPPLY);
    }
}
