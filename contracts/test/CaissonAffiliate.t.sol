// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {PoolKey} from "v4-core/src/types/PoolKey.sol";
import {CaissonBase} from "./utils/CaissonBase.sol";
import {HeldSwapRouter} from "./utils/HeldSwapRouter.sol";
import {CaissonLauncher} from "../src/CaissonLauncher.sol";
import {CaissonHook} from "../src/CaissonHook.sol";
import {CaissonAffiliate, ISwapRouter} from "../src/CaissonAffiliate.sol";

contract CaissonAffiliateTest is CaissonBase {
    CaissonAffiliate aff;
    HeldSwapRouter held;
    address coin;
    address ucoin;

    function setUp() public override {
        super.setUp();
        held = new HeldSwapRouter(manager);
        aff = new CaissonAffiliate(launcher, hook, ISwapRouter(address(held)));
        coin = _launchSimple(NATIVE);
        ucoin = _launchSimple(address(usdc));
    }

    // ---------------------------------------------------------------- helpers

    function _open(address c, uint16 bps) internal {
        vm.startPrank(creator);
        aff.open(c, bps);
        launcher.setCreator(c, address(aff));
        vm.stopPrank();
    }

    function _call(address c, bool buy, uint256 amount, address to) internal view returns (bytes[] memory inputs) {
        inputs = new bytes[](1);
        inputs[0] = abi.encode(hook.poolKeyOf(c), buy == hook.configOf(c).quoteIs0, amount, to);
    }

    function _buy(address c, address who, address link, uint256 amount) internal {
        bytes[] memory inputs = _call(c, true, amount, who);
        address quote = hook.configOf(c).quote;
        if (quote == NATIVE) {
            vm.deal(who, who.balance + amount);
            vm.prank(who);
            aff.trade{value: amount}(c, link, NATIVE, amount, "", inputs, block.timestamp);
        } else {
            usdc.mint(who, amount);
            vm.startPrank(who);
            usdc.approve(address(aff), amount);
            aff.trade(c, link, quote, amount, "", inputs, block.timestamp);
            vm.stopPrank();
        }
    }

    function _sell(address c, address who, address link, uint256 amount) internal {
        bytes[] memory inputs = _call(c, false, amount, who);
        vm.startPrank(who);
        IERC20(c).approve(address(aff), amount);
        aff.trade(c, link, c, amount, "", inputs, block.timestamp);
        vm.stopPrank();
    }

    function _list(address c) internal pure returns (address[] memory l) {
        l = new address[](1);
        l[0] = c;
    }

    function _claim(address who, address c) internal {
        vm.prank(who);
        aff.claim(_list(c));
    }

    // ---------------------------------------------------------------- opening

    function test_open_onlyCreatorAndRange() public {
        vm.expectRevert(CaissonAffiliate.OnlyCreator.selector);
        vm.prank(alice);
        aff.open(coin, 3_000);
        vm.startPrank(creator);
        vm.expectRevert(abi.encodeWithSelector(CaissonAffiliate.BadShare.selector, uint16(999)));
        aff.open(coin, 999);
        vm.expectRevert(abi.encodeWithSelector(CaissonAffiliate.BadShare.selector, uint16(5_001)));
        aff.open(coin, 5_001);
        aff.open(coin, 1_000);
        aff.open(coin, 5_000);
        vm.stopPrank();
        assertFalse(aff.isOpen(coin), "waits for the hand-over");
    }

    function test_open_unknownCoin() public {
        vm.prank(creator);
        vm.expectRevert(CaissonAffiliate.OnlyCreator.selector);
        aff.open(address(0xBAD), 3_000);
    }

    function test_notOpen_tradeWorksWithoutCredit() public {
        _buy(coin, alice, bob, 1 ether);
        assertGt(IERC20(coin).balanceOf(alice), 0);
        assertEq(aff.broughtBy(coin, alice), address(0));
        assertEq(aff.earned(coin, bob), 0);
        vm.prank(creator);
        hook.claimCreatorFees(coin); // the creator's own claim is untouched
    }

    // ---------------------------------------------------------------- earning

    function test_buyAndSell_exactShare() public {
        _open(coin, 3_000);
        _buy(coin, alice, bob, 1 ether);
        uint256 tax = 0.03 ether; // 3% of 1 OKB, no platform share
        assertEq(hook.creatorFees(coin), tax);
        assertEq(aff.earned(coin, bob), (tax * 3) / 10);
        assertEq(aff.broughtBy(coin, alice), bob);

        uint256 bal = alice.balance;
        uint256 before = hook.creatorFees(coin);
        _sell(coin, alice, address(0), IERC20(coin).balanceOf(alice)); // no link needed any more
        uint256 sellTax = hook.creatorFees(coin) - before;
        assertGt(alice.balance, bal, "seller paid by the router");
        assertEq(aff.earned(coin, bob), (tax * 3) / 10 + (sellTax * 3) / 10);

        uint256 due = aff.earned(coin, bob);
        uint256 bobBal = bob.balance;
        _claim(bob, coin);
        assertEq(bob.balance - bobBal, due);
        uint256 creatorBal = creator.balance;
        vm.prank(creator);
        aff.withdraw(coin);
        assertEq(creator.balance - creatorBal, tax + sellTax - due);
        assertEq(address(aff).balance, 0);
        assertEq(aff.ownerBalance(coin), 0);
    }

    function test_usdcCoin() public {
        _open(ucoin, 5_000);
        _buy(ucoin, alice, bob, 100e6);
        assertEq(aff.earned(ucoin, bob), 1.5e6);
        _sell(ucoin, alice, carol, IERC20(ucoin).balanceOf(alice) / 2);
        assertEq(aff.earned(ucoin, carol), 0, "the first link stays");
        uint256 due = aff.earned(ucoin, bob);
        _claim(bob, ucoin);
        assertEq(usdc.balanceOf(bob), due);
        vm.prank(creator);
        aff.close(ucoin);
        assertEq(usdc.balanceOf(address(aff)), 0);
    }

    function test_traderPaysTheSame() public {
        uint256 snap = vm.snapshotState();
        _buy(coin, alice, address(0), 1 ether);
        uint256 plain = IERC20(coin).balanceOf(alice);
        vm.revertToState(snap);
        _open(coin, 5_000);
        _buy(coin, alice, bob, 1 ether);
        assertEq(IERC20(coin).balanceOf(alice), plain);
    }

    function test_platformShareUntouched() public {
        vm.prank(admin);
        launcher.setPlatformShare(1_500);
        vm.warp(block.timestamp + 48 hours);
        address c = _launchSimple(NATIVE);
        _open(c, 3_000);
        _buy(c, alice, bob, 1 ether);
        assertEq(hook.platformFees(NATIVE), 0.0045 ether);
        assertEq(hook.creatorFees(c), 0.0255 ether);
        assertEq(aff.earned(c, bob), 0.00765 ether);
    }

    function test_firstLinkWins_and_badLinksIgnored() public {
        _open(coin, 3_000);
        _buy(coin, alice, alice, 1 ether); // own link
        _buy(coin, alice, creator, 1 ether); // the creator's link
        assertEq(aff.broughtBy(coin, alice), address(0));
        _sell(coin, alice, bob, IERC20(coin).balanceOf(alice) / 4); // a sale does not tie
        assertEq(aff.broughtBy(coin, alice), address(0));
        _buy(coin, alice, bob, 1 ether);
        _buy(coin, alice, carol, 1 ether);
        assertEq(aff.broughtBy(coin, alice), bob);
        assertEq(aff.earned(coin, carol), 0);
        assertEq(aff.earned(coin, bob), 2 * 0.009 ether);
    }

    // ---------------------------------------------------------------- the creator's control

    function test_setShare_laterTradesOnly() public {
        _open(coin, 5_000);
        _buy(coin, alice, bob, 1 ether);
        vm.expectRevert(CaissonAffiliate.OnlyCreator.selector);
        vm.prank(alice);
        aff.setShare(coin, 1_000);
        vm.prank(creator);
        aff.setShare(coin, 1_000);
        assertEq(aff.earned(coin, bob), 0.015 ether);
        _buy(coin, alice, bob, 1 ether);
        assertEq(aff.earned(coin, bob), 0.015 ether + 0.003 ether);
    }

    function test_close_returnsRole_affiliateKeepsEarnings() public {
        _buy(coin, carol, address(0), 2 ether); // tax from before the offer belongs to the creator
        _open(coin, 3_000);
        _buy(coin, alice, bob, 1 ether);
        vm.expectRevert(CaissonAffiliate.OnlyCreator.selector);
        vm.prank(alice);
        aff.close(coin);
        uint256 bal = creator.balance;
        vm.prank(creator);
        aff.close(coin);
        assertEq(creator.balance - bal, 0.06 ether + 0.021 ether);
        assertEq(launcher.creatorOf(coin), creator);
        assertEq(address(aff).balance, 0.009 ether);
        // after closing: trades still work, nobody earns, the creator claims as before
        _buy(coin, alice, bob, 1 ether);
        assertEq(aff.earned(coin, bob), 0.009 ether);
        vm.prank(creator);
        hook.claimCreatorFees(coin);
        _claim(bob, coin);
        assertEq(address(aff).balance, 0);
        vm.prank(creator);
        vm.expectRevert(CaissonAffiliate.NotOpen.selector);
        aff.close(coin);
        // nothing left for the creator to take twice
        vm.prank(creator);
        assertEq(aff.withdraw(coin), 0);
    }

    function test_reopenByNextCreator() public {
        _open(coin, 3_000);
        _buy(coin, alice, bob, 1 ether);
        vm.startPrank(creator);
        aff.close(coin);
        launcher.setCreator(coin, carol);
        vm.stopPrank();
        vm.startPrank(carol);
        aff.open(coin, 2_000);
        launcher.setCreator(coin, address(aff));
        vm.stopPrank();
        vm.prank(creator);
        vm.expectRevert(CaissonAffiliate.OnlyCreator.selector);
        aff.withdraw(coin);
        _buy(coin, alice, address(0), 1 ether);
        assertEq(aff.earned(coin, bob), 0.009 ether + 0.006 ether);
        uint256 bal = carol.balance;
        vm.prank(carol);
        aff.withdraw(coin);
        assertEq(carol.balance - bal, 0.024 ether);
        _claim(bob, coin);
        assertEq(address(aff).balance, 0);
    }

    // ---------------------------------------------------------------- safety

    function test_coinsWithTheSameQuoteStaySeparate() public {
        address c2 = _launchSimple(NATIVE);
        _open(coin, 5_000);
        _open(c2, 1_000);
        _buy(coin, alice, bob, 1 ether);
        _buy(c2, alice, carol, 3 ether);
        vm.prank(creator);
        aff.withdraw(c2);
        assertEq(address(aff).balance, 0.009 ether);
        _claim(bob, c2); // nothing there
        assertEq(bob.balance, 0);
        _claim(bob, coin);
        assertEq(bob.balance, 0.015 ether);
        _claim(carol, c2);
        assertEq(carol.balance, 0.009 ether);
    }

    function test_wrongValue() public {
        bytes[] memory inputs = _call(coin, true, 1 ether, alice);
        vm.deal(alice, 5 ether);
        vm.startPrank(alice);
        vm.expectRevert(CaissonAffiliate.BadValue.selector);
        aff.trade{value: 2 ether}(coin, bob, NATIVE, 1 ether, "", inputs, block.timestamp);
        vm.expectRevert(CaissonAffiliate.BadValue.selector);
        aff.trade{value: 1}(coin, bob, coin, 1 ether, "", inputs, block.timestamp);
        vm.expectRevert(CaissonAffiliate.NotPoolManager.selector);
        (bool ok,) = address(aff).call{value: 1}("");
        ok;
        vm.stopPrank();
    }

    function test_moneyCannotBeLeftHere() public {
        _open(coin, 3_000);
        _buy(coin, alice, bob, 1 ether);
        uint256 amount = IERC20(coin).balanceOf(alice);
        vm.startPrank(alice);
        IERC20(coin).approve(address(aff), amount);
        // a route that pays this contract instead of the trader: OKB from the PoolManager is accepted by receive(),
        // so the balance check below shows it is never counted as anyone's earnings
        bytes[] memory inputs = _call(coin, false, amount, address(aff));
        aff.trade(coin, bob, coin, amount, "", inputs, block.timestamp);
        vm.stopPrank();
        uint256 stray = address(aff).balance;
        assertGt(stray, 0);
        vm.prank(creator);
        aff.withdraw(coin);
        _claim(bob, coin);
        assertEq(address(aff).balance, stray, "booked money is exactly what the hook paid");
    }

    function test_reentrancyBlocked() public {
        _open(coin, 3_000);
        Reenter r = new Reenter(aff, coin);
        _buy(coin, alice, address(r), 1 ether);
        vm.expectRevert(CaissonAffiliate.PayFailed.selector);
        r.claim();
        r.calm();
        r.claim();
        assertEq(address(r).balance, 0.009 ether);
    }

    /// @dev The creator opens the same coin again while `close` is still paying them: the books stay right.
    function test_reopenInsideTheClosingPayment() public {
        _open(coin, 3_000);
        ReopenInPayment boss = new ReopenInPayment(aff, launcher, coin);
        vm.startPrank(creator);
        aff.close(coin);
        launcher.setCreator(coin, address(boss));
        vm.stopPrank();
        boss.open(2_000);
        _buy(coin, alice, bob, 1 ether);
        boss.close(5_000);
        assertEq(launcher.creatorOf(coin), address(aff), "open again");
        assertEq(address(boss).balance, 0.024 ether);
        assertEq(address(aff).balance, 0.006 ether);
        _buy(coin, alice, address(0), 1 ether);
        assertEq(aff.earned(coin, bob), 0.006 ether + 0.015 ether);
        boss.close(0);
        assertEq(address(boss).balance, 0.024 ether + 0.015 ether);
        _claim(bob, coin);
        assertEq(bob.balance, 0.021 ether);
        assertEq(address(aff).balance, 0);
    }

    /// @dev Whatever the creator does with the offer, the money already earned by an affiliate stays theirs.
    function test_creatorCannotTakeEarnings() public {
        _open(coin, 5_000);
        _buy(coin, alice, bob, 1 ether);
        vm.startPrank(creator);
        aff.withdraw(coin);
        aff.setShare(coin, 1_000);
        aff.withdraw(coin);
        aff.close(coin);
        aff.withdraw(coin);
        aff.open(coin, 1_000);
        aff.withdraw(coin);
        launcher.setCreator(coin, address(aff));
        aff.withdraw(coin);
        aff.close(coin);
        aff.claim(_list(coin));
        vm.stopPrank();
        assertEq(address(aff).balance, 0.015 ether);
        _claim(bob, coin);
        assertEq(bob.balance, 0.015 ether);
    }

    function testFuzz_split(uint96 a, uint96 b, uint16 bps, uint8 tax) public {
        uint256 x = bound(a, 1e6, 50 ether);
        uint256 y = bound(b, 1e6, 50 ether);
        bps = uint16(bound(bps, 1_000, 5_000));
        CaissonLauncher.LaunchParams memory p = _params(NATIVE);
        p.taxBps = uint16(bound(tax, 1, 5)) * 100;
        address c = _launch(creator, p);
        _open(c, bps);
        _buy(c, alice, bob, x);
        _buy(c, carol, address(0), y);
        uint256 fees = hook.creatorFees(c);
        uint256 due = aff.earned(c, bob);
        assertLe(due * 2, fees + 1);
        uint256 bal = creator.balance;
        vm.prank(creator);
        aff.close(c);
        assertEq(creator.balance - bal, fees - due);
        _claim(bob, c);
        assertEq(bob.balance, due);
        assertEq(address(aff).balance, 0);
    }
}

contract Reenter {
    CaissonAffiliate immutable aff;
    address immutable coin;
    bool quiet;

    constructor(CaissonAffiliate a, address c) {
        (aff, coin) = (a, c);
    }

    function calm() external {
        quiet = true;
    }

    function claim() public {
        address[] memory l = new address[](1);
        l[0] = coin;
        aff.claim(l);
    }

    receive() external payable {
        if (!quiet) claim();
    }
}

contract ReopenInPayment {
    CaissonAffiliate immutable aff;
    CaissonLauncher immutable launcher;
    address immutable coin;
    uint16 next;

    constructor(CaissonAffiliate a, CaissonLauncher l, address c) {
        (aff, launcher, coin) = (a, l, c);
    }

    function open(uint16 bps) public {
        aff.open(coin, bps);
        launcher.setCreator(coin, address(aff));
    }

    function close(uint16 reopenAt) external {
        next = reopenAt;
        aff.close(coin);
    }

    receive() external payable {
        if (next != 0) open(next);
    }
}
