// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {Test} from "forge-std/Test.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {PoolManager} from "v4-core/src/PoolManager.sol";
import {IPoolManager} from "v4-core/src/interfaces/IPoolManager.sol";
import {PoolSwapTest} from "v4-core/src/test/PoolSwapTest.sol";
import {PoolKey} from "v4-core/src/types/PoolKey.sol";
import {PoolId} from "v4-core/src/types/PoolId.sol";
import {Currency} from "v4-core/src/types/Currency.sol";
import {BalanceDelta} from "v4-core/src/types/BalanceDelta.sol";
import {Hooks} from "v4-core/src/libraries/Hooks.sol";
import {TickMath} from "v4-core/src/libraries/TickMath.sol";
import {FullMath} from "v4-core/src/libraries/FullMath.sol";
import {StateLibrary} from "v4-core/src/libraries/StateLibrary.sol";
import {MockUSDC} from "../../src/mocks/MockUSDC.sol";
import {CaissonLauncher} from "../../src/CaissonLauncher.sol";
import {CaissonHook} from "../../src/CaissonHook.sol";

/// @notice Full CAISSON stack on a local chain: the real Uniswap v4 PoolManager (v4-core v4.0.0), mock USDC
///         (6 decimals), launcher, hook (placed at an address carrying its flags) and the planned X Layer
///         settings: native OKB tiers 35 / 59 OKB with first-buy caps 1 / 1.8 OKB, USDC tiers 3,000 / 5,000.
abstract contract CaissonBase is Test {
    using StateLibrary for IPoolManager;

    uint256 constant OKB = 1e18;
    uint256 constant USDC = 1e6;
    uint256 constant SUPPLY = 1_000_000_000e18;
    address constant NATIVE = address(0);
    address constant BURN = 0x000000000000000000000000000000000000dEaD;
    uint160 constant HOOK_FLAGS = Hooks.BEFORE_INITIALIZE_FLAG | Hooks.BEFORE_SWAP_FLAG | Hooks.AFTER_SWAP_FLAG
        | Hooks.BEFORE_SWAP_RETURNS_DELTA_FLAG | Hooks.AFTER_SWAP_RETURNS_DELTA_FLAG;

    IPoolManager manager;
    MockUSDC usdc;
    CaissonLauncher launcher;
    CaissonHook hook;
    PoolSwapTest router;

    address admin = makeAddr("admin");
    address treasury = makeAddr("treasury");
    address keeper = makeAddr("keeper");
    address creator = makeAddr("creator");
    address alice = makeAddr("alice");
    address bob = makeAddr("bob");
    address carol = makeAddr("carol");

    function setUp() public virtual {
        manager = new PoolManager(address(this));
        usdc = new MockUSDC();
        launcher = new CaissonLauncher(manager, admin, treasury);
        address hookAddr =
            address(uint160(uint256(keccak256("caisson.hook"))) & ~uint160(Hooks.ALL_HOOK_MASK) | HOOK_FLAGS);
        deployCodeTo("CaissonHook.sol:CaissonHook", abi.encode(manager, address(launcher)), hookAddr);
        hook = CaissonHook(hookAddr);
        vm.startPrank(admin);
        launcher.initialize(hook);
        launcher.setQuote(NATIVE, true, uint128(35 * OKB), uint128(59 * OKB), uint128(1 * OKB), uint128(18 * OKB / 10));
        launcher.setQuote(
            address(usdc), true, uint128(3_000 * USDC), uint128(5_000 * USDC), uint128(85 * USDC), uint128(153 * USDC)
        );
        launcher.setKeeper(keeper);
        vm.stopPrank();
        router = new PoolSwapTest(manager);
    }

    function _params(address quote) internal pure returns (CaissonLauncher.LaunchParams memory p) {
        p = CaissonLauncher.LaunchParams({
            name: "Caisson Test",
            symbol: "OTEST",
            metadataURI: "ipfs://meta",
            quote: quote,
            tier: 0,
            taxBps: 300,
            dividend: false,
            holderBps: 0,
            burnBps: 0,
            antiSnipe: false,
            firstBuy: 0
        });
    }

    function _launch(address who, CaissonLauncher.LaunchParams memory p) internal returns (address token) {
        uint256 value;
        if (p.quote == NATIVE) {
            value = p.firstBuy;
            vm.deal(who, who.balance + value);
        } else if (p.firstBuy != 0) {
            usdc.mint(who, p.firstBuy);
            vm.prank(who);
            usdc.approve(address(launcher), p.firstBuy);
        }
        vm.prank(who);
        (token,) = launcher.launch{value: value}(p);
    }

    function _launchSimple(address quote) internal returns (address) {
        return _launch(creator, _params(quote));
    }

    /// @dev Swaps on a coin's pool. buy = quote -> coin. Returns what `who` paid and received.
    function _swap(address token, address who, bool buy, bool exactIn, uint256 amount)
        internal
        returns (uint256 paid, uint256 received)
    {
        PoolKey memory key = hook.poolKeyOf(token);
        CaissonHook.PoolConfig memory c = hook.configOf(token);
        bool zeroForOne = buy == c.quoteIs0;
        uint256 value;
        if (c.quote == NATIVE && buy) {
            value = exactIn ? amount : 1_000_000 * OKB; // exact-out: the router refunds what is left
            vm.deal(who, who.balance + value);
        } else if (buy) {
            usdc.mint(who, exactIn ? amount : 1_000_000_000 * USDC);
        }
        vm.startPrank(who);
        if (c.quote != NATIVE) usdc.approve(address(router), type(uint256).max);
        IERC20(token).approve(address(router), type(uint256).max);
        BalanceDelta d = router.swap{value: value}(
            key,
            IPoolManager.SwapParams({
                zeroForOne: zeroForOne,
                amountSpecified: exactIn ? -int256(amount) : int256(amount),
                sqrtPriceLimitX96: zeroForOne ? TickMath.MIN_SQRT_PRICE + 1 : TickMath.MAX_SQRT_PRICE - 1
            }),
            PoolSwapTest.TestSettings({takeClaims: false, settleUsingBurn: false}),
            ""
        );
        vm.stopPrank();
        int128 inSide = zeroForOne ? d.amount0() : d.amount1();
        int128 outSide = zeroForOne ? d.amount1() : d.amount0();
        paid = uint256(uint128(-inSide));
        received = uint256(uint128(outSide));
    }

    /// @dev Market cap (in quote units) implied by the pool's current price for the whole supply.
    function _mcap(address token) internal view returns (uint256) {
        PoolKey memory key = hook.poolKeyOf(token);
        (uint160 sqrtP,,,) = manager.getSlot0(PoolId.wrap(keccak256(abi.encode(key))));
        uint256 p = FullMath.mulDiv(uint256(sqrtP), uint256(sqrtP), 1 << 96); // price X96
        bool tokenIs0 = Currency.unwrap(key.currency0) == token;
        // tokenIs0: price = quote per token; else price = tokens per quote.
        return tokenIs0 ? FullMath.mulDiv(SUPPLY, p, 1 << 96) : FullMath.mulDiv(SUPPLY, 1 << 96, p);
    }

    /// @dev The hook's ERC-6909 claims of a quote asset inside the PoolManager.
    function _claims(address quote) internal view returns (uint256) {
        return manager.balanceOf(address(hook), Currency.wrap(quote).toId());
    }

    function _balance(address quote, address who) internal view returns (uint256) {
        return quote == NATIVE ? who.balance : usdc.balanceOf(who);
    }
}
