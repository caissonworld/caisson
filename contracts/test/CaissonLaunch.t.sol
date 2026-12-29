// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {CaissonBase} from "./utils/CaissonBase.sol";
import {CaissonLauncher} from "../src/CaissonLauncher.sol";
import {CaissonHook} from "../src/CaissonHook.sol";
import {CaissonToken} from "../src/CaissonToken.sol";
import {CaissonTax} from "../src/libraries/CaissonTax.sol";
import {IPoolManager} from "v4-core/src/interfaces/IPoolManager.sol";
import {PoolSwapTest} from "v4-core/src/test/PoolSwapTest.sol";
import {TickMath} from "v4-core/src/libraries/TickMath.sol";
import {PoolKey} from "v4-core/src/types/PoolKey.sol";

contract CaissonLaunchTest is CaissonBase {
    // ------------------------------------------------------------------ launch shape

    function test_LaunchNative_OpensAtTierAndLocksSupply() public {
        address token = _launchSimple(NATIVE);
        assertEq(launcher.creatorOf(token), creator);
        assertTrue(launcher.isCaisson(token));
        assertEq(launcher.launchCount(), 1);
        assertEq(IERC20(token).totalSupply(), SUPPLY);
        // The whole supply sits in the PoolManager (position) or was burned as rounding dust.
        assertEq(IERC20(token).balanceOf(address(launcher)), 0);
        assertEq(IERC20(token).balanceOf(address(manager)) + IERC20(token).balanceOf(BURN), SUPPLY);
        assertLt(IERC20(token).balanceOf(BURN), SUPPLY / 1e6);
        // Opens at about 35 OKB (start rounded to the tick spacing, at most ~2% off).
        assertApproxEqRel(_mcap(token), 35 * OKB, 0.025e18);
        CaissonHook.PoolConfig memory c = hook.configOf(token);
        assertEq(c.quote, NATIVE);
        assertTrue(c.quoteIs0);
        assertEq(c.taxBps, 300);
        assertEq(c.platformBps, 0);
        assertFalse(c.dividend);
    }

    function test_LaunchTiers_BothQuotes() public {
        CaissonLauncher.LaunchParams memory p = _params(NATIVE);
        p.tier = 1;
        assertApproxEqRel(_mcap(_launch(creator, p)), 59 * OKB, 0.025e18);
        p = _params(address(usdc));
        assertApproxEqRel(_mcap(_launch(creator, p)), 3_000 * USDC, 0.025e18);
        p.tier = 1;
        assertApproxEqRel(_mcap(_launch(creator, p)), 5_000 * USDC, 0.025e18);
    }

    function test_Token_PlainFixedSupply() public {
        CaissonToken token = CaissonToken(_launchSimple(NATIVE));
        assertEq(token.name(), "Caisson Test");
        assertEq(token.symbol(), "OTEST");
        assertEq(token.metadataURI(), "ipfs://meta");
        assertEq(token.launcher(), address(launcher));
        assertEq(token.decimals(), 18);
    }

    // ------------------------------------------------------------------ first buy

    function test_FirstBuy_TaxFreeAndWithinCap() public {
        CaissonLauncher.LaunchParams memory p = _params(NATIVE);
        p.firstBuy = 1 * OKB;
        address token = _launch(creator, p);
        uint256 got = IERC20(token).balanceOf(creator);
        // x*y=k with a 35 OKB virtual reserve: 1 / (35 + 1) of the supply, about 2.78%.
        assertApproxEqRel(got, SUPPLY / 36, 0.03e18);
        assertEq(hook.creatorFees(token), 0);
        assertEq(_claims(NATIVE), 0);
        assertEq(address(launcher).balance, 0);
    }

    function test_FirstBuy_HighTierCap() public {
        CaissonLauncher.LaunchParams memory p = _params(NATIVE);
        p.tier = 1;
        p.firstBuy = 18 * OKB / 10;
        address token = _launch(creator, p);
        assertApproxEqRel(IERC20(token).balanceOf(creator), SUPPLY * 18 / 608, 0.03e18);
    }

    function test_FirstBuy_USDC() public {
        CaissonLauncher.LaunchParams memory p = _params(address(usdc));
        p.firstBuy = 85 * USDC;
        address token = _launch(creator, p);
        assertGt(IERC20(token).balanceOf(creator), 0);
        assertEq(usdc.balanceOf(address(launcher)), 0);
        assertEq(hook.creatorFees(token), 0);
    }

    function test_RevertWhen_FirstBuyAboveCap() public {
        CaissonLauncher.LaunchParams memory p = _params(NATIVE);
        p.firstBuy = 1 * OKB + 1;
        vm.deal(creator, p.firstBuy);
        vm.prank(creator);
        vm.expectRevert(abi.encodeWithSelector(CaissonLauncher.FirstBuyTooLarge.selector, p.firstBuy, 1 * OKB));
        launcher.launch{value: p.firstBuy}(p);
    }

    function test_RevertWhen_ValueMismatch() public {
        CaissonLauncher.LaunchParams memory p = _params(NATIVE);
        p.firstBuy = 0.5e18;
        vm.deal(creator, 1 * OKB);
        vm.prank(creator);
        vm.expectRevert(CaissonLauncher.BadValue.selector);
        launcher.launch{value: 0.4e18}(p);

        p = _params(address(usdc));
        vm.prank(creator);
        vm.expectRevert(CaissonLauncher.BadValue.selector);
        launcher.launch{value: 1}(p);
    }

    // ------------------------------------------------------------------ parameter checks

    function test_RevertWhen_BadParams() public {
        CaissonLauncher.LaunchParams memory p = _params(NATIVE);
        uint16[4] memory badTax = [uint16(0), 50, 250, 600];
        for (uint256 i; i < badTax.length; ++i) {
            p.taxBps = badTax[i];
            vm.prank(creator);
            vm.expectRevert(abi.encodeWithSelector(CaissonLauncher.BadTax.selector, badTax[i]));
            launcher.launch(p);
        }
        p = _params(NATIVE);
        p.tier = 2;
        vm.prank(creator);
        vm.expectRevert(abi.encodeWithSelector(CaissonLauncher.BadTier.selector, uint8(2)));
        launcher.launch(p);

        p = _params(NATIVE);
        p.holderBps = 100; // standard coins have no holder split
        vm.prank(creator);
        vm.expectRevert(CaissonLauncher.BadSplit.selector);
        launcher.launch(p);

        p.dividend = true;
        p.holderBps = 0; // dividend coins need a holder part
        vm.prank(creator);
        vm.expectRevert(CaissonLauncher.BadSplit.selector);
        launcher.launch(p);

        p.holderBps = 8_000;
        p.burnBps = 2_001;
        vm.prank(creator);
        vm.expectRevert(CaissonLauncher.BadSplit.selector);
        launcher.launch(p);

        p = _params(makeAddr("randomToken"));
        vm.prank(creator);
        vm.expectRevert(abi.encodeWithSelector(CaissonLauncher.QuoteNotAllowed.selector, p.quote));
        launcher.launch(p);

        p = _params(NATIVE);
        p.name = "123456789012345678901234567890123"; // 33 bytes
        vm.prank(creator);
        vm.expectRevert(CaissonLauncher.BadName.selector);
        launcher.launch(p);

        p = _params(NATIVE);
        p.symbol = "";
        vm.prank(creator);
        vm.expectRevert(CaissonLauncher.BadSymbol.selector);
        launcher.launch(p);
    }

    function test_Paused_BlocksLaunchNotTrading() public {
        address token = _launchSimple(NATIVE);
        vm.prank(admin);
        launcher.setLaunchesPaused(true);
        vm.prank(creator);
        vm.expectRevert(CaissonLauncher.Paused.selector);
        launcher.launch(_params(NATIVE));
        _swap(token, alice, true, true, 1 * OKB);
        assertGt(IERC20(token).balanceOf(alice), 0);
    }

    function test_RevertWhen_NotLauncherRegistersOrInitialises() public {
        address token = _launchSimple(NATIVE);
        CaissonHook.PoolConfig memory c = hook.configOf(token);
        PoolKey memory key = hook.poolKeyOf(token);
        vm.expectRevert(CaissonHook.NotLauncher.selector);
        hook.registerPool(key, c);
    }

    // ------------------------------------------------------------------ tax

    function test_Tax_AllFourSwapShapes_Native() public {
        _taxShapes(NATIVE, 1 * OKB);
    }

    function test_Tax_AllFourSwapShapes_USDC() public {
        _taxShapes(address(usdc), 100 * USDC);
    }

    function _taxShapes(address quote, uint256 unit) internal {
        address token = _launchSimple(quote);
        uint256 booked;

        // Exact-in buy: tax is 3% of what was paid.
        (uint256 paid,) = _swap(token, alice, true, true, unit);
        assertEq(paid, unit);
        booked += CaissonTax.taxOf(unit, 300);
        assertEq(hook.creatorFees(token), booked);

        // Exact-out buy: tax on top of the pool's price.
        uint256 before = hook.creatorFees(token);
        _swap(token, alice, true, false, 1_000_000e18);
        assertGt(hook.creatorFees(token), before);
        booked = hook.creatorFees(token);

        // Exact-in sell: tax is 3% of the quote the pool pays out.
        uint256 sellAmount = IERC20(token).balanceOf(alice) / 4;
        uint256 q0 = _balance(quote, alice);
        _swap(token, alice, false, true, sellAmount);
        uint256 net = _balance(quote, alice) - q0;
        uint256 taxSell = hook.creatorFees(token) - booked;
        assertApproxEqAbs(taxSell, CaissonTax.taxOf(net + taxSell, 300), 2);
        booked = hook.creatorFees(token);

        // Exact-out sell: seller receives exactly the asked net, tax comes on top.
        uint256 want = unit / 10;
        q0 = _balance(quote, alice);
        _swap(token, alice, false, false, want);
        assertEq(_balance(quote, alice) - q0, want);
        assertEq(hook.creatorFees(token) - booked, CaissonTax.taxOnNet(want, 300));

        // All tax sits in the hook as claims; nothing for the platform at 0%.
        assertEq(hook.platformFees(quote), 0);
        assertEq(_claims(quote), hook.creatorFees(token));
    }

    function test_Tax_CreatorClaimsAndRoleMoves() public {
        address token = _launchSimple(NATIVE);
        _swap(token, alice, true, true, 2 * OKB);
        uint256 fees = hook.creatorFees(token);
        assertEq(fees, 0.06e18);

        vm.prank(alice);
        vm.expectRevert(CaissonHook.OnlyCreator.selector);
        hook.claimCreatorFees(token);

        uint256 b0 = creator.balance;
        vm.prank(creator);
        assertEq(hook.claimCreatorFees(token), fees);
        assertEq(creator.balance - b0, fees);
        assertEq(hook.creatorFees(token), 0);
        assertEq(_claims(NATIVE), 0);

        vm.prank(alice);
        vm.expectRevert(CaissonLauncher.OnlyCreator.selector);
        launcher.setCreator(token, alice);
        vm.prank(creator);
        launcher.setCreator(token, bob);
        _swap(token, alice, true, true, 1 * OKB);
        vm.prank(bob);
        assertEq(hook.claimCreatorFees(token), 0.03e18);
    }

    function testFuzz_Tax_ClaimsAlwaysCoverBookedFees(uint96 buyIn, uint8 sellShare, uint16 taxPct) public {
        uint16 taxBps = uint16((uint256(taxPct) % 5 + 1) * 100);
        uint256 amount = bound(uint256(buyIn), 1e9, 30 * OKB);
        CaissonLauncher.LaunchParams memory p = _params(NATIVE);
        p.taxBps = taxBps;
        address token = _launch(creator, p);
        _swap(token, alice, true, true, amount);
        uint256 bal = IERC20(token).balanceOf(alice);
        uint256 sell = bal * (uint256(sellShare) % 100 + 1) / 100;
        if (sell != 0) _swap(token, alice, false, true, sell);
        assertEq(_claims(NATIVE), hook.creatorFees(token) + hook.platformFees(NATIVE));
    }

    // ------------------------------------------------------------------ platform share

    function test_PlatformShare_StartsAtZero_IncreaseWaits48h() public {
        assertEq(launcher.currentPlatformShare(), 0);
        vm.prank(admin);
        launcher.setPlatformShare(1_500);
        assertEq(launcher.platformShareBps(), 0);
        assertEq(launcher.pendingShareBps(), 1_500);
        assertEq(launcher.pendingShareAt(), block.timestamp + 48 hours);

        address early = _launchSimple(NATIVE);
        assertEq(hook.configOf(early).platformBps, 0);

        vm.warp(block.timestamp + 48 hours - 1);
        assertEq(hook.configOf(_launchSimple(NATIVE)).platformBps, 0);
        vm.warp(block.timestamp + 1);
        assertEq(launcher.currentPlatformShare(), 1_500);
        address late = _launchSimple(NATIVE);
        assertEq(hook.configOf(late).platformBps, 1_500);
        assertEq(launcher.platformShareBps(), 1_500);
        assertEq(launcher.pendingShareAt(), 0);

        // Late coin: 15% of the tax to the platform. Early coin: still 100% to its creator.
        _swap(late, alice, true, true, 1 * OKB);
        assertEq(hook.platformFees(NATIVE), 0.0045e18);
        assertEq(hook.creatorFees(late), 0.0255e18);
        _swap(early, alice, true, true, 1 * OKB);
        assertEq(hook.creatorFees(early), 0.03e18);
        assertEq(hook.platformFees(NATIVE), 0.0045e18);

        uint256 t0 = treasury.balance;
        hook.claimPlatformFees(NATIVE); // anyone can trigger, always paid to the treasury
        assertEq(treasury.balance - t0, 0.0045e18);
    }

    function test_PlatformShare_CapAndOwnerOnly() public {
        vm.prank(admin);
        vm.expectRevert(abi.encodeWithSelector(CaissonLauncher.ShareTooHigh.selector, uint16(2_001)));
        launcher.setPlatformShare(2_001);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(Ownable.OwnableUnauthorizedAccount.selector, alice));
        launcher.setPlatformShare(100);
    }

    function test_PlatformShare_DecreaseIsImmediateAndCancelsIncrease() public {
        vm.startPrank(admin);
        launcher.setPlatformShare(2_000);
        vm.warp(block.timestamp + 48 hours);
        assertEq(launcher.currentPlatformShare(), 2_000);
        launcher.setPlatformShare(500); // applies the matured 20%, then lowers to 5% at once
        assertEq(launcher.platformShareBps(), 500);
        launcher.setPlatformShare(1_000); // scheduled
        launcher.setPlatformShare(200); // immediate, cancels the scheduled 10%
        vm.stopPrank();
        assertEq(launcher.platformShareBps(), 200);
        assertEq(launcher.pendingShareAt(), 0);
        vm.warp(block.timestamp + 72 hours);
        assertEq(launcher.currentPlatformShare(), 200);
    }

    function test_PlatformShare_Cancel() public {
        vm.startPrank(admin);
        launcher.setPlatformShare(1_000);
        launcher.cancelPlatformShare();
        vm.stopPrank();
        vm.warp(block.timestamp + 49 hours);
        assertEq(launcher.currentPlatformShare(), 0);
        assertEq(hook.configOf(_launchSimple(NATIVE)).platformBps, 0);
    }

    // ------------------------------------------------------------------ anti-sniper

    function test_AntiSnipe_CapsOneTransactionInFirstTwoMinutes() public {
        CaissonLauncher.LaunchParams memory p = _params(NATIVE);
        p.antiSnipe = true;
        address token = _launch(creator, p);
        PoolKey memory key = hook.poolKeyOf(token);
        // 0.5 OKB buys ~1.36% of the supply at a 35 OKB start: refused.
        vm.deal(alice, 1 * OKB);
        vm.startPrank(alice);
        vm.expectRevert();
        router.swap{value: 0.5e18}(key, _buyParams(0.5e18), _settings(), "");
        vm.stopPrank();
        // 0.2 OKB (~0.55%) is fine on its own; two of them inside ONE transaction pass 1% and are refused.
        _swap(token, alice, true, true, 0.2e18);
        DoubleBuyer bot = new DoubleBuyer(router);
        vm.deal(address(bot), 1 * OKB);
        vm.expectRevert();
        bot.buyTwice(key, _buyParams(0.2e18));
        // The same bot buying once stays under the cap.
        bot.buyOnce(key, _buyParams(0.2e18));
        assertGt(IERC20(token).balanceOf(address(bot)), 0);
    }

    function test_AntiSnipe_EndsAfterTwoMinutesAndOffSwitch() public {
        CaissonLauncher.LaunchParams memory p = _params(NATIVE);
        p.antiSnipe = true;
        address guarded = _launch(creator, p);
        vm.warp(block.timestamp + 2 minutes);
        _swap(guarded, alice, true, true, 2 * OKB);
        assertGt(IERC20(guarded).balanceOf(alice), SUPPLY / 100);

        address open = _launchSimple(NATIVE); // switch off
        _swap(open, bob, true, true, 2 * OKB);
        assertGt(IERC20(open).balanceOf(bob), SUPPLY / 100);
    }

    function test_AntiSnipe_FirstBuyExempt() public {
        CaissonLauncher.LaunchParams memory p = _params(NATIVE);
        p.antiSnipe = true;
        p.firstBuy = 1 * OKB; // ~2.78% of the supply
        address token = _launch(creator, p);
        assertGt(IERC20(token).balanceOf(creator), SUPPLY / 100);
    }

    /// @dev Exact-in buy with native OKB (OKB is currency0, so a buy is zeroForOne).
    function _buyParams(uint256 amount) internal pure returns (IPoolManager.SwapParams memory) {
        return IPoolManager.SwapParams({
            zeroForOne: true, amountSpecified: -int256(amount), sqrtPriceLimitX96: TickMath.MIN_SQRT_PRICE + 1
        });
    }

    function _settings() internal pure returns (PoolSwapTest.TestSettings memory) {
        return PoolSwapTest.TestSettings({takeClaims: false, settleUsingBurn: false});
    }
}

/// @dev Two buys inside one transaction, the way a sniper contract would split an order.
contract DoubleBuyer {
    PoolSwapTest internal immutable router;

    constructor(PoolSwapTest router_) {
        router = router_;
    }

    function buyTwice(PoolKey calldata key, IPoolManager.SwapParams calldata params) external {
        uint256 v = uint256(-params.amountSpecified);
        router.swap{value: v}(key, params, PoolSwapTest.TestSettings({takeClaims: false, settleUsingBurn: false}), "");
        router.swap{value: v}(key, params, PoolSwapTest.TestSettings({takeClaims: false, settleUsingBurn: false}), "");
    }

    function buyOnce(PoolKey calldata key, IPoolManager.SwapParams calldata params) external {
        uint256 v = uint256(-params.amountSpecified);
        router.swap{value: v}(key, params, PoolSwapTest.TestSettings({takeClaims: false, settleUsingBurn: false}), "");
    }

    receive() external payable {}
}
