// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {IPoolManager} from "v4-core/src/interfaces/IPoolManager.sol";
import {PoolKey} from "v4-core/src/types/PoolKey.sol";
import {Currency} from "v4-core/src/types/Currency.sol";
import {BalanceDelta} from "v4-core/src/types/BalanceDelta.sol";
import {TickMath} from "v4-core/src/libraries/TickMath.sol";

/// @notice Stand-in for the Universal Router: spends what it holds on one v4 swap per input and pays `to`.
///         input = abi.encode(PoolKey key, bool zeroForOne, uint256 amountIn, address to)
contract HeldSwapRouter {
    IPoolManager immutable pm;

    constructor(IPoolManager pm_) {
        pm = pm_;
    }

    receive() external payable {}

    function execute(bytes calldata, bytes[] calldata inputs, uint256 deadline) external payable {
        require(block.timestamp <= deadline, "late");
        for (uint256 i; i < inputs.length; ++i) {
            pm.unlock(inputs[i]);
        }
    }

    function unlockCallback(bytes calldata data) external returns (bytes memory) {
        (PoolKey memory key, bool zeroForOne, uint256 amountIn, address to) =
            abi.decode(data, (PoolKey, bool, uint256, address));
        BalanceDelta d = pm.swap(
            key,
            IPoolManager.SwapParams({
                zeroForOne: zeroForOne,
                amountSpecified: -int256(amountIn),
                sqrtPriceLimitX96: zeroForOne ? TickMath.MIN_SQRT_PRICE + 1 : TickMath.MAX_SQRT_PRICE - 1
            }),
            ""
        );
        (Currency cin, Currency cout) = zeroForOne ? (key.currency0, key.currency1) : (key.currency1, key.currency0);
        (int128 din, int128 dout) = zeroForOne ? (d.amount0(), d.amount1()) : (d.amount1(), d.amount0());
        uint256 owe = uint256(uint128(-din));
        if (Currency.unwrap(cin) == address(0)) {
            pm.settle{value: owe}();
        } else {
            pm.sync(cin);
            IERC20(Currency.unwrap(cin)).transfer(address(pm), owe);
            pm.settle();
        }
        pm.take(cout, to, uint256(uint128(dout)));
        return "";
    }
}
