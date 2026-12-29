// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {CaissonBase} from "./utils/CaissonBase.sol";
import {CaissonLauncher} from "../src/CaissonLauncher.sol";
import {CaissonHook} from "../src/CaissonHook.sol";
import {CaissonDividendToken} from "../src/CaissonDividendToken.sol";

contract CaissonDividendTest is CaissonBase {
    /// @dev Dividend coin: 3% tax; of it 50% holders, 20% burn, 30% creator.
    function _launchDividend(address quote, uint256 firstBuy) internal returns (CaissonDividendToken) {
        CaissonLauncher.LaunchParams memory p = _params(quote);
        p.dividend = true;
        p.holderBps = 5_000;
        p.burnBps = 2_000;
        p.firstBuy = firstBuy;
        return CaissonDividendToken(_launch(creator, p));
    }

    function test_Exclusions() public {
        CaissonDividendToken t = _launchDividend(NATIVE, 0);
        assertTrue(t.isExcluded(address(manager)));
        assertTrue(t.isExcluded(address(hook)));
        assertTrue(t.isExcluded(address(launcher)));
        assertTrue(t.isExcluded(BURN));
        assertFalse(t.isExcluded(alice));
        assertEq(t.eligibleSupply(), 0); // everything is in the pool
        assertEq(t.hook(), address(hook));
    }

    function test_SplitAndHeldBackUntilHolders() public {
        CaissonDividendToken t = _launchDividend(NATIVE, 0);
        // First trade: nobody eligible yet, so the holders' part is held back.
        _swap(address(t), alice, true, true, 1 * OKB);
        uint256 tax = 0.03e18;
        assertEq(hook.holderReserve(address(t)), tax / 2);
        assertEq(hook.burnReserve(address(t)), tax / 5);
        assertEq(hook.creatorFees(address(t)), tax - tax / 2 - tax / 5);
        assertEq(t.undistributed(), tax / 2);
        assertEq(t.dividendOf(alice), 0);

        // Second trade: the held-back part plus the new one go to the holders at that moment (alice only).
        _swap(address(t), bob, true, true, 1 * OKB);
        assertEq(t.undistributed(), 0);
        assertApproxEqAbs(t.dividendOf(alice), tax, 2);
        assertEq(t.dividendOf(bob), 0);
        assertEq(
            _claims(NATIVE),
            hook.holderReserve(address(t)) + hook.burnReserve(address(t)) + hook.creatorFees(address(t))
        );
    }

    function test_ProRataAndClaimInNativeOkb() public {
        CaissonDividendToken t = _launchDividend(NATIVE, 1 * OKB); // creator holds ~2.78%, tax free
        assertEq(hook.holderReserve(address(t)), 0);
        _swap(address(t), alice, true, true, 1 * OKB);
        // Alice's own buy pays to the holders before her coins arrive: all of it is the creator's.
        assertEq(t.dividendOf(alice), 0);
        uint256 creatorDiv = t.dividendOf(creator);
        assertApproxEqAbs(creatorDiv, 0.015e18, 2);

        _swap(address(t), bob, true, true, 1 * OKB);
        uint256 a = t.dividendOf(alice);
        uint256 c = t.dividendOf(creator) - creatorDiv;
        uint256 balA = t.balanceOf(alice);
        uint256 balC = t.balanceOf(creator);
        // Shares follow balances.
        assertApproxEqRel(a * balC, c * balA, 1e12);
        assertApproxEqAbs(a + c, 0.015e18, 2);

        uint256 b0 = alice.balance;
        vm.prank(alice);
        uint256 paid = hook.claimDividends(address(t));
        assertEq(paid, a);
        assertEq(alice.balance - b0, a);
        assertEq(t.dividendOf(alice), 0);
        vm.prank(alice);
        assertEq(hook.claimDividends(address(t)), 0);
    }

    function test_TransfersMoveFutureDividendsOnly() public {
        CaissonDividendToken t = _launchDividend(NATIVE, 0);
        _swap(address(t), alice, true, true, 1 * OKB);
        _swap(address(t), bob, true, true, 1 * OKB); // pays alice
        uint256 aliceBefore = t.dividendOf(alice);
        uint256 half = t.balanceOf(alice) / 2;
        vm.prank(alice);
        t.transfer(carol, half);
        // Moving coins keeps what was already earned where it was.
        assertEq(t.dividendOf(alice), aliceBefore);
        assertEq(t.dividendOf(carol), 0);

        _swap(address(t), bob, false, true, t.balanceOf(bob) / 2); // a sell also pays holders
        uint256 gainA = t.dividendOf(alice) - aliceBefore;
        uint256 gainC = t.dividendOf(carol);
        assertGt(gainC, 0);
        assertApproxEqRel(gainA * t.balanceOf(carol), gainC * t.balanceOf(alice), 1e12);
    }

    function test_ExcludedNeverEarn_SumNeverExceedsReserve() public {
        CaissonDividendToken t = _launchDividend(NATIVE, 0);
        _swap(address(t), alice, true, true, 3 * OKB);
        _swap(address(t), bob, true, true, 2 * OKB);
        _swap(address(t), alice, false, true, t.balanceOf(alice) / 3);
        assertEq(t.dividendOf(address(manager)), 0);
        assertEq(t.dividendOf(BURN), 0);
        uint256 owed = t.dividendOf(alice) + t.dividendOf(bob);
        assertLe(owed, hook.holderReserve(address(t)));
        assertApproxEqAbs(owed + t.undistributed(), hook.holderReserve(address(t)), 3);
    }

    function test_OnlyHookBooks() public {
        CaissonDividendToken t = _launchDividend(NATIVE, 0);
        vm.expectRevert(CaissonDividendToken.NotHook.selector);
        t.distribute(1);
        vm.expectRevert(CaissonDividendToken.NotHook.selector);
        t.withdrawFor(alice);
    }

    function test_RevertWhen_ClaimOnStandardCoin() public {
        address token = _launchSimple(NATIVE);
        vm.expectRevert(CaissonHook.NotDividendCoin.selector);
        hook.claimDividends(token);
    }

    function test_DividendCoin_USDC() public {
        CaissonDividendToken t = _launchDividend(address(usdc), 0);
        _swap(address(t), alice, true, true, 100 * USDC);
        _swap(address(t), bob, true, true, 100 * USDC);
        uint256 a = t.dividendOf(alice);
        assertGt(a, 0);
        vm.prank(alice);
        hook.claimDividends(address(t));
        assertEq(usdc.balanceOf(alice), a);
    }

    // ------------------------------------------------------------------ buyback and burn

    function test_BuybackAndBurn() public {
        CaissonDividendToken t = _launchDividend(NATIVE, 0);
        _swap(address(t), alice, true, true, 5 * OKB);
        uint256 reserve = hook.burnReserve(address(t));
        assertEq(reserve, 0.03e18); // 20% of the 0.15 OKB tax

        vm.prank(alice);
        vm.expectRevert(CaissonHook.NotAllowed.selector);
        hook.buybackAndBurn(address(t), reserve, 0);

        vm.prank(creator); // not even the creator (sandwich risk)
        vm.expectRevert(CaissonHook.NotAllowed.selector);
        hook.buybackAndBurn(address(t), reserve, 0);

        vm.prank(keeper);
        vm.expectRevert(CaissonHook.AmountTooLarge.selector);
        hook.buybackAndBurn(address(t), reserve + 1, 0);

        vm.prank(keeper);
        vm.expectRevert(); // slippage
        hook.buybackAndBurn(address(t), reserve, type(uint256).max);

        uint256 burned0 = t.balanceOf(BURN);
        uint256 claims0 = _claims(NATIVE);
        uint256 creatorFees0 = hook.creatorFees(address(t));
        vm.prank(keeper);
        uint256 burned = hook.buybackAndBurn(address(t), reserve / 2, 1);
        assertGt(burned, 0);
        assertEq(t.balanceOf(BURN) - burned0, burned);
        assertEq(hook.burnReserve(address(t)), reserve - reserve / 2);
        assertEq(claims0 - _claims(NATIVE), reserve / 2);
        assertEq(hook.creatorFees(address(t)), creatorFees0); // the hook's own swap pays no tax

        vm.prank(keeper);
        hook.buybackAndBurn(address(t), reserve - reserve / 2, 1);
        assertEq(hook.burnReserve(address(t)), 0);
        assertEq(
            _claims(NATIVE), hook.holderReserve(address(t)) + hook.creatorFees(address(t)) + hook.platformFees(NATIVE)
        );
    }

    function testFuzz_HolderLedgerStaysSolvent(uint96 x, uint96 y, uint8 sellPct, uint8 movePct) public {
        CaissonDividendToken t = _launchDividend(NATIVE, 0.5e18);
        _swap(address(t), alice, true, true, bound(uint256(x), 1e12, 20 * OKB));
        _swap(address(t), bob, true, true, bound(uint256(y), 1e12, 20 * OKB));
        uint256 move = t.balanceOf(alice) * (uint256(movePct) % 100) / 100;
        if (move != 0) {
            vm.prank(alice);
            t.transfer(carol, move);
        }
        uint256 sell = t.balanceOf(bob) * (uint256(sellPct) % 100 + 1) / 100;
        _swap(address(t), bob, false, true, sell);
        _swap(address(t), carol, true, true, 1e15);
        uint256 owed = t.dividendOf(alice) + t.dividendOf(bob) + t.dividendOf(carol) + t.dividendOf(creator);
        assertLe(owed, hook.holderReserve(address(t)));
        assertEq(
            _claims(NATIVE),
            hook.holderReserve(address(t)) + hook.burnReserve(address(t)) + hook.creatorFees(address(t))
                + hook.platformFees(NATIVE)
        );
        // Everyone can claim; the reserve never goes negative.
        address[4] memory who = [alice, bob, carol, creator];
        for (uint256 i; i < 4; ++i) {
            vm.prank(who[i]);
            hook.claimDividends(address(t));
        }
        assertEq(
            _claims(NATIVE),
            hook.holderReserve(address(t)) + hook.burnReserve(address(t)) + hook.creatorFees(address(t))
        );
    }
}
