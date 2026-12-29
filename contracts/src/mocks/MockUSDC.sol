// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {MockERC20} from "./MockERC20.sol";

/// @title MockUSDC
/// @notice Test stand-in for native Circle USDC on X Layer (6 decimals).
contract MockUSDC is MockERC20 {
    constructor() MockERC20("USDC", "USDC", 6) {}
}
