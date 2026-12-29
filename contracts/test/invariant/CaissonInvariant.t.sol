// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {Test} from "forge-std/Test.sol";
import {CommonBase} from "forge-std/Base.sol";
import {StdCheats} from "forge-std/StdCheats.sol";
import {StdUtils} from "forge-std/StdUtils.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {PoolManager} from "v4-core/src/PoolManager.sol";
import {IPoolManager} from "v4-core/src/interfaces/IPoolManager.sol";
import {PoolSwapTest} from "v4-core/src/test/PoolSwapTest.sol";
import {PoolKey} from "v4-core/src/types/PoolKey.sol";
import {Currency} from "v4-core/src/types/Currency.sol";
import {Hooks} from "v4-core/src/libraries/Hooks.sol";
import {TickMath} from "v4-core/src/libraries/TickMath.sol";
import {MockUSDC} from "../../src/mocks/MockUSDC.sol";
import {CaissonLauncher} from "../../src/CaissonLauncher.sol";
import {CaissonHook} from "../../src/CaissonHook.sol";
import {CaissonDividendToken} from "../../src/CaissonDividendToken.sol";

/// @notice Random buys (exact in / exact out), sells, transfers, claims and buybacks on four coins:
///         OKB standard (platform 0%), OKB dividend (platform 15%), USDC standard and USDC dividend.
contract CaissonHandler is CommonBase, StdCheats, StdUtils {
    CaissonHook public hook;
    PoolSwapTest public router;
    MockUSDC public usdc;
    address public keeper;
    address[] public coins;
    address[] public actors;
    mapping(address => address) public creatorOf;
    uint256 public calls;

    constructor(
        CaissonHook hook_,
        PoolSwapTest router_,
        MockUSDC usdc_,
        address keeper_,
        address[] memory coins_,
        address[] memory actors_,
        address[] memory creators_
    ) {
        hook = hook_;
        router = router_;
        usdc = usdc_;
        keeper = keeper_;
        coins = coins_;
        actors = actors_;
        for (uint256 i; i < coins_.length; ++i) creatorOf[coins_[i]] = creators_[i];
    }

    function coinCount() external view returns (uint256) {
        return coins.length;
    }

    function actorCount() external view returns (uint256) {
        return actors.length;
    }

    function _coin(uint256 i) internal view returns (address) {
        return coins[i % coins.length];
    }

    function _actor(uint256 i) internal view returns (address) {
        return actors[i % actors.length];
    }

    function _swap(address token, address who, bool buy, bool exactIn, uint256 amount) internal {
        PoolKey memory key = hook.poolKeyOf(token);
        CaissonHook.PoolConfig memory c = hook.configOf(token);
        bool zeroForOne = buy == c.quoteIs0;
        uint256 value;
        if (buy && c.quote == address(0)) {
            value = exactIn ? amount : 1_000 ether;
            vm.deal(who, who.balance + value);
        } else if (buy) {
            usdc.mint(who, exactIn ? amount : 100_000_000e6);
        }
        vm.startPrank(who);
        if (c.quote != address(0)) usdc.approve(address(router), type(uint256).max);
        IERC20(token).approve(address(router), type(uint256).max);
        try router.swap{value: value}(
            key,
            IPoolManager.SwapParams({
                zeroForOne: zeroForOne,
                amountSpecified: exactIn ? -int256(amount) : int256(amount),
                sqrtPriceLimitX96: zeroForOne ? TickMath.MIN_SQRT_PRICE + 1 : TickMath.MAX_SQRT_PRICE - 1
            }),
            PoolSwapTest.TestSettings({takeClaims: false, settleUsingBurn: false}),
            ""
        ) {}
            catch {}
        vm.stopPrank();
        ++calls;
    }

    function buy(uint256 coinSeed, uint256 actorSeed, uint256 amount, bool exactIn) external {
        address token = _coin(coinSeed);
        bool native = hook.configOf(token).quote == address(0);
        if (exactIn) {
            amount = native ? bound(amount, 1e12, 20 ether) : bound(amount, 1e4, 2_000e6);
        } else {
            amount = bound(amount, 1e18, 20_000_000e18); // coins out
        }
        _swap(token, _actor(actorSeed), true, exactIn, amount);
    }

    function sell(uint256 coinSeed, uint256 actorSeed, uint256 pct, bool exactIn) external {
        address token = _coin(coinSeed);
        address who = _actor(actorSeed);
        uint256 bal = IERC20(token).balanceOf(who);
        if (bal < 1e15) return;
        if (exactIn) {
            _swap(token, who, false, true, bal * bound(pct, 1, 100) / 100);
        } else {
            bool native = hook.configOf(token).quote == address(0);
            _swap(token, who, false, false, native ? bound(pct, 1e9, 0.05 ether) : bound(pct, 1, 5e6));
        }
    }

    function transfer(uint256 coinSeed, uint256 fromSeed, uint256 toSeed, uint256 pct) external {
        address token = _coin(coinSeed);
        address from = _actor(fromSeed);
        uint256 amount = IERC20(token).balanceOf(from) * bound(pct, 0, 100) / 100;
        vm.prank(from);
        IERC20(token).transfer(_actor(toSeed), amount);
        ++calls;
    }

    function claimDividends(uint256 coinSeed, uint256 actorSeed) external {
        address token = _coin(coinSeed);
        if (!hook.configOf(token).dividend) return;
        vm.prank(_actor(actorSeed));
        hook.claimDividends(token);
        ++calls;
    }

    function claimCreator(uint256 coinSeed) external {
        address token = _coin(coinSeed);
        vm.prank(creatorOf[token]);
        hook.claimCreatorFees(token);
        ++calls;
    }

    function claimPlatform(bool native) external {
        hook.claimPlatformFees(native ? address(0) : address(usdc));
        ++calls;
    }

    function buyback(uint256 coinSeed, uint256 pct) external {
        address token = _coin(coinSeed);
        uint256 reserve = hook.burnReserve(token);
        uint256 amount = reserve * bound(pct, 1, 100) / 100;
        if (amount == 0) return;
        vm.prank(keeper);
        hook.buybackAndBurn(token, amount, 0);
        ++calls;
    }

    function wait(uint256 secs) external {
        vm.warp(block.timestamp + bound(secs, 1, 3 days));
    }
}

contract CaissonInvariantTest is Test {
    uint160 constant HOOK_FLAGS = Hooks.BEFORE_INITIALIZE_FLAG | Hooks.BEFORE_SWAP_FLAG | Hooks.AFTER_SWAP_FLAG
        | Hooks.BEFORE_SWAP_RETURNS_DELTA_FLAG | Hooks.AFTER_SWAP_RETURNS_DELTA_FLAG;
    uint256 constant SUPPLY = 1_000_000_000e18;
    address constant BURN = 0x000000000000000000000000000000000000dEaD;

    IPoolManager manager;
    MockUSDC usdc;
    CaissonLauncher launcher;
    CaissonHook hook;
    CaissonHandler handler;
    address[] coins;
    address[] actors;
    address admin = makeAddr("admin");
    address treasury = makeAddr("treasury");
    address keeper = makeAddr("keeper");

    function setUp() public {
        manager = new PoolManager(address(this));
        usdc = new MockUSDC();
        launcher = new CaissonLauncher(manager, admin, treasury);
        address hookAddr =
            address(uint160(uint256(keccak256("caisson.inv.hook"))) & ~uint160(Hooks.ALL_HOOK_MASK) | HOOK_FLAGS);
        deployCodeTo("CaissonHook.sol:CaissonHook", abi.encode(manager, address(launcher)), hookAddr);
        hook = CaissonHook(hookAddr);
        vm.startPrank(admin);
        launcher.initialize(hook);
        launcher.setQuote(address(0), true, 35 ether, 59 ether, 1 ether, 1.8 ether);
        launcher.setQuote(address(usdc), true, 3_000e6, 5_000e6, 85e6, 153e6);
        launcher.setKeeper(keeper);
        vm.stopPrank();

        address[] memory creators = new address[](4);
        for (uint256 i; i < 4; ++i) creators[i] = makeAddr(string.concat("creator", vm.toString(i)));
        coins.push(_launch(creators[0], address(0), false, 0, 0, 0));
        vm.prank(admin);
        launcher.setPlatformShare(1_500);
        vm.warp(block.timestamp + 48 hours);
        coins.push(_launch(creators[1], address(0), true, 5_000, 2_000, 0.5 ether));
        coins.push(_launch(creators[2], address(usdc), false, 0, 0, 0));
        coins.push(_launch(creators[3], address(usdc), true, 6_000, 1_000, 50e6));

        for (uint256 i; i < 5; ++i) actors.push(makeAddr(string.concat("actor", vm.toString(i))));
        actors.push(creators[1]);
        actors.push(creators[3]);
        PoolSwapTest router = new PoolSwapTest(manager);
        handler = new CaissonHandler(hook, router, usdc, keeper, coins, actors, creators);
        targetContract(address(handler));
    }

    function _launch(address who, address quote, bool dividend, uint16 holderBps, uint16 burnBps, uint256 firstBuy)
        internal
        returns (address token)
    {
        CaissonLauncher.LaunchParams memory p = CaissonLauncher.LaunchParams({
            name: "Invariant",
            symbol: "INV",
            metadataURI: "",
            quote: quote,
            tier: 0,
            taxBps: 400,
            dividend: dividend,
            holderBps: holderBps,
            burnBps: burnBps,
            antiSnipe: false,
            firstBuy: firstBuy
        });
        uint256 value;
        if (quote == address(0)) {
            value = firstBuy;
            vm.deal(who, firstBuy);
        } else if (firstBuy != 0) {
            usdc.mint(who, firstBuy);
            vm.prank(who);
            usdc.approve(address(launcher), firstBuy);
        }
        vm.prank(who);
        (token,) = launcher.launch{value: value}(p);
    }

    function _booked(address quote) internal view returns (uint256 sum) {
        sum = hook.platformFees(quote);
        for (uint256 i; i < coins.length; ++i) {
            if (hook.configOf(coins[i]).quote != quote) continue;
            sum += hook.creatorFees(coins[i]) + hook.holderReserve(coins[i]) + hook.burnReserve(coins[i]);
        }
    }

    /// The hook's claims in the PoolManager always equal everything it owes, per quote asset.
    function invariant_ClaimsEqualBooked() public view {
        assertEq(manager.balanceOf(address(hook), Currency.wrap(address(0)).toId()), _booked(address(0)));
        assertEq(manager.balanceOf(address(hook), Currency.wrap(address(usdc)).toId()), _booked(address(usdc)));
    }

    /// The PoolManager holds at least what the hook can claim (claims are backed by real assets).
    function invariant_ClaimsBacked() public view {
        assertGe(address(manager).balance, _booked(address(0)));
        assertGe(usdc.balanceOf(address(manager)), _booked(address(usdc)));
    }

    /// No holder can claim more than the dividend reserve; eligible supply matches non-excluded balances.
    function invariant_DividendLedger() public view {
        for (uint256 i; i < coins.length; ++i) {
            if (!hook.configOf(coins[i]).dividend) continue;
            CaissonDividendToken t = CaissonDividendToken(coins[i]);
            uint256 owed;
            uint256 eligible;
            for (uint256 j; j < actors.length; ++j) {
                owed += t.dividendOf(actors[j]);
                eligible += t.balanceOf(actors[j]);
            }
            assertLe(owed, hook.holderReserve(coins[i]));
            assertEq(t.eligibleSupply(), eligible);
            assertEq(
                t.eligibleSupply(),
                SUPPLY - t.balanceOf(address(manager)) - t.balanceOf(BURN) - t.balanceOf(address(hook))
                    - t.balanceOf(address(launcher))
            );
        }
    }

    /// Supply never changes and the launcher keeps nothing.
    function invariant_SupplyFixed() public view {
        for (uint256 i; i < coins.length; ++i) {
            assertEq(IERC20(coins[i]).totalSupply(), SUPPLY);
            assertEq(IERC20(coins[i]).balanceOf(address(launcher)), 0);
        }
    }

    /// Terms fixed at launch never move.
    function invariant_TermsFixed() public view {
        assertEq(hook.configOf(coins[0]).platformBps, 0);
        assertEq(hook.configOf(coins[1]).platformBps, 1_500);
        assertEq(hook.configOf(coins[1]).holderBps, 5_000);
        assertEq(hook.configOf(coins[3]).taxBps, 400);
    }
}
