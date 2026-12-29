// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Math} from "@openzeppelin/contracts/utils/math/Math.sol";

/// @title CaissonTax
/// @notice Trade tax maths. Every CAISSON coin has its own tax (1% to 5%, fixed at launch), taken in the quote
///         asset on buys and sells alike. Rounding favours the collected side: the tax rounds up.
library CaissonTax {
    uint256 internal constant BPS = 10_000;

    /// @notice Tax owed on a trade of `amount` quote units at `taxBps`, rounded up.
    function taxOf(uint256 amount, uint256 taxBps) internal pure returns (uint256) {
        return Math.mulDiv(amount, taxBps, BPS, Math.Rounding.Ceil);
    }

    /// @notice Tax on top of a net amount, so that the tax is `taxBps` of (net + tax), rounded up. Used when the
    ///         swap fixes the after-tax side (exact-output sells, exact-output buys).
    function taxOnNet(uint256 net, uint256 taxBps) internal pure returns (uint256) {
        return Math.mulDiv(net, taxBps, BPS - taxBps, Math.Rounding.Ceil);
    }

    /// @notice Splits a tax into platform / holders / burn / creator. The platform part comes off the top; the
    ///         rest is shared by the coin's own split (holders + burn, creator takes the remainder). The parts
    ///         always sum to `tax`, so no dust is ever stranded.
    function split(uint256 tax, uint256 platformBps, uint256 holderBps, uint256 burnBps)
        internal
        pure
        returns (uint256 platform, uint256 holders, uint256 burn, uint256 creator)
    {
        platform = tax * platformBps / BPS;
        uint256 rest = tax - platform;
        holders = rest * holderBps / BPS;
        burn = rest * burnBps / BPS;
        creator = rest - holders - burn;
    }
}
