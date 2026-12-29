// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {Test} from "forge-std/Test.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {IERC20Metadata} from "@openzeppelin/contracts/token/ERC20/extensions/IERC20Metadata.sol";
import {IPoolManager} from "v4-core/src/interfaces/IPoolManager.sol";
import {PoolSwapTest} from "v4-core/src/test/PoolSwapTest.sol";
import {PoolKey} from "v4-core/src/types/PoolKey.sol";
import {Currency} from "v4-core/src/types/Currency.sol";
import {Hooks} from "v4-core/src/libraries/Hooks.sol";
import {TickMath} from "v4-core/src/libraries/TickMath.sol";
import {CaissonLauncher} from "../../src/CaissonLauncher.sol";
import {CaissonHook} from "../../src/CaissonHook.sol";
import {CaissonDividendToken} from "../../src/CaissonDividendToken.sol";

/// @notice The CAISSON stack against the REAL X Layer mainnet (fork): official Uniswap v4 PoolManager, native OKB
///         and native Circle USDC. Skipped unless XLAYER_RPC is set, e.g.
///         XLAYER_RPC=https://rpc.xlayer.tech forge test --match-path test/fork/*
contract CaissonXLayerForkTest is Test {
    IPoolManager constant PM = IPoolManager(0x360E68faCcca8cA495c1B759Fd9EEe466db9FB32);
    address constant USDC = 0xB6CEceAB302E2E4948951eE7843FC24E92933061;
    uint160 constant HOOK_FLAGS = Hooks.BEFORE_INITIALIZE_FLAG | Hooks.BEFORE_SWAP_FLAG | Hooks.AFTER_SWAP_FLAG
        | Hooks.BEFORE_SWAP_RETURNS_DELTA_FLAG | Hooks.AFTER_SWAP_RETURNS_DELTA_FLAG;

    CaissonLauncher launcher;
    CaissonHook hook;
    PoolSwapTest router;
    address admin = makeAddr("admin");
    address treasury = makeAddr("treasury");
    address creator = makeAddr("creator");
    address alice = makeAddr("alice");

    function setUp() public {
        string memory rpc = vm.envOr("XLAYER_RPC", string(""));
        if (bytes(rpc).length == 0) {
            vm.skip(true);
            return;
        }
        vm.createSelectFork(rpc);
        assertEq(block.chainid, 196);
        assertGt(address(PM).code.length, 0, "PoolManager missing");
        assertEq(IERC20Metadata(USDC).decimals(), 6);

        launcher = new CaissonLauncher(PM, admin, treasury);
        address hookAddr =
            address(uint160(uint256(keccak256("caisson.fork.hook"))) & ~uint160(Hooks.ALL_HOOK_MASK) | HOOK_FLAGS);
        deployCodeTo("CaissonHook.sol:CaissonHook", abi.encode(PM, address(launcher)), hookAddr);
        hook = CaissonHook(hookAddr);
        vm.startPrank(admin);
        launcher.initialize(hook);
        launcher.setQuote(address(0), true, 35e18, 59e18, 1e18, 1.8e18);
        launcher.setQuote(USDC, true, 3_000e6, 5_000e6, 85e6, 153e6);
        vm.stopPrank();
        router = new PoolSwapTest(PM);
    }

    function _p(address quote, bool dividend) internal pure returns (CaissonLauncher.LaunchParams memory p) {
        p = CaissonLauncher.LaunchParams({
            name: "Fork Coin",
            symbol: "FORK",
            metadataURI: "ipfs://fork",
            quote: quote,
            tier: 0,
            taxBps: 200,
            dividend: dividend,
            holderBps: dividend ? 6_000 : 0,
            burnBps: 0,
            antiSnipe: true,
            firstBuy: 0
        });
    }

    function test_Fork_NativeOkbLaunchTradeClaim() public {
        CaissonLauncher.LaunchParams memory p = _p(address(0), false);
        p.firstBuy = 1e18;
        vm.deal(creator, 2e18);
        vm.prank(creator);
        (address token,) = launcher.launch{value: 1e18}(p);
        assertGt(IERC20(token).balanceOf(creator), 0);

        PoolKey memory key = hook.poolKeyOf(token);
        vm.deal(alice, 1e18);
        vm.prank(alice);
        router.swap{value: 0.3e18}(
            key,
            IPoolManager.SwapParams({
                zeroForOne: true, amountSpecified: -0.3e18, sqrtPriceLimitX96: TickMath.MIN_SQRT_PRICE + 1
            }),
            PoolSwapTest.TestSettings({takeClaims: false, settleUsingBurn: false}),
            ""
        );
        assertGt(IERC20(token).balanceOf(alice), 0);
        assertEq(hook.creatorFees(token), 0.006e18); // 2% of 0.3 OKB

        uint256 b0 = creator.balance;
        vm.prank(creator);
        hook.claimCreatorFees(token);
        assertEq(creator.balance - b0, 0.006e18);
    }

    function test_Fork_UsdcDividendCoin() public {
        vm.prank(creator);
        (address token,) = launcher.launch(_p(USDC, true));
        PoolKey memory key = hook.poolKeyOf(token);
        bool zeroForOne = Currency.unwrap(key.currency0) == USDC;
        deal(USDC, alice, 1_000e6);
        vm.startPrank(alice);
        IERC20(USDC).approve(address(router), type(uint256).max);
        IERC20(token).approve(address(router), type(uint256).max);
        for (uint256 i; i < 2; ++i) {
            router.swap(
                key,
                IPoolManager.SwapParams({
                    zeroForOne: zeroForOne,
                    amountSpecified: -20e6, // ~0.65% of the supply each, under the anti-sniper cap
                    sqrtPriceLimitX96: zeroForOne ? TickMath.MIN_SQRT_PRICE + 1 : TickMath.MAX_SQRT_PRICE - 1
                }),
                PoolSwapTest.TestSettings({takeClaims: false, settleUsingBurn: false}),
                ""
            );
        }
        vm.stopPrank();
        uint256 owed = CaissonDividendToken(token).dividendOf(alice);
        assertGt(owed, 0);
        uint256 u0 = IERC20(USDC).balanceOf(alice);
        vm.prank(alice);
        hook.claimDividends(token);
        assertEq(IERC20(USDC).balanceOf(alice) - u0, owed);
    }
}
