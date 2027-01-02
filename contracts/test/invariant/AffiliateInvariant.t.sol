// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {CommonBase} from "forge-std/Base.sol";
import {StdUtils} from "forge-std/StdUtils.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {CaissonBase} from "../utils/CaissonBase.sol";
import {HeldSwapRouter} from "../utils/HeldSwapRouter.sol";
import {MockUSDC} from "../../src/mocks/MockUSDC.sol";
import {CaissonLauncher} from "../../src/CaissonLauncher.sol";
import {CaissonHook} from "../../src/CaissonHook.sol";
import {CaissonAffiliate, ISwapRouter} from "../../src/CaissonAffiliate.sol";

/// @notice Random opens, closes, share changes, hand-overs to another creator, trades with and without links,
///         trades around the affiliate contract, claims and withdrawals on two OKB coins and one USDC coin.
contract AffiliateHandler is CommonBase, StdUtils {
    CaissonAffiliate public aff;
    CaissonHook public hook;
    CaissonLauncher public launcher;
    HeldSwapRouter public held;
    MockUSDC public usdc;
    address[] public coins;
    address[] public people; // traders, affiliates and the two creators
    address[2] public creators;
    uint256 public trades;

    constructor(
        CaissonAffiliate aff_,
        HeldSwapRouter held_,
        MockUSDC usdc_,
        address[] memory coins_,
        address[] memory people_,
        address[2] memory creators_
    ) {
        (aff, held, usdc) = (aff_, held_, usdc_);
        (hook, launcher) = (aff_.hook(), aff_.launcher());
        (coins, people, creators) = (coins_, people_, creators_);
    }

    function _coin(uint256 i) internal view returns (address) {
        return coins[i % coins.length];
    }

    function _who(uint256 i) internal view returns (address) {
        return people[i % people.length];
    }

    function open(uint256 c, uint16 bps) external {
        address coin = _coin(c);
        address now_ = launcher.creatorOf(coin);
        if (now_ == address(aff)) return;
        vm.startPrank(now_);
        aff.open(coin, uint16(bound(bps, 1_000, 5_000)));
        launcher.setCreator(coin, address(aff));
        vm.stopPrank();
    }

    function setShare(uint256 c, uint16 bps) external {
        address coin = _coin(c);
        if (!aff.isOpen(coin)) return;
        (address owner,,,,) = aff.offers(coin);
        vm.prank(owner);
        aff.setShare(coin, uint16(bound(bps, 1_000, 5_000)));
    }

    function withdraw(uint256 c) external {
        (address owner,,,,) = aff.offers(_coin(c));
        if (owner == address(0)) return;
        vm.prank(owner);
        aff.withdraw(_coin(c));
    }

    function close(uint256 c, bool sellOn) external {
        address coin = _coin(c);
        if (!aff.isOpen(coin)) return;
        (address owner,,,,) = aff.offers(coin);
        vm.startPrank(owner);
        aff.close(coin);
        if (sellOn) launcher.setCreator(coin, owner == creators[0] ? creators[1] : creators[0]);
        vm.stopPrank();
    }

    function claim(uint256 p) external {
        vm.prank(_who(p));
        aff.claim(coins);
    }

    function buy(uint256 c, uint256 p, uint256 link, uint256 amount, bool around) external {
        address coin = _coin(c);
        address who = _who(p);
        CaissonHook.PoolConfig memory cfg = hook.configOf(coin);
        bool native = cfg.quote == address(0);
        amount = native ? bound(amount, 1, 20 ether) : bound(amount, 1, 2_000e6);
        bytes[] memory inputs = new bytes[](1);
        inputs[0] = abi.encode(hook.poolKeyOf(coin), cfg.quoteIs0, amount, who);
        if (native) vm.deal(who, who.balance + amount);
        else usdc.mint(who, amount);
        vm.startPrank(who);
        if (around) {
            if (!native) usdc.transfer(address(held), amount);
            try held.execute{value: native ? amount : 0}("", inputs, block.timestamp) {} catch {}
        } else {
            if (!native) usdc.approve(address(aff), amount);
            try aff.trade{value: native ? amount : 0}(
                coin, link % 4 == 0 ? address(0) : _who(link), cfg.quote, amount, "", inputs, block.timestamp
            ) {
                ++trades;
            } catch {}
        }
        vm.stopPrank();
    }

    function sell(uint256 c, uint256 p, uint256 link, uint256 pct) external {
        address coin = _coin(c);
        address who = _who(p);
        uint256 amount = IERC20(coin).balanceOf(who) * bound(pct, 1, 100) / 100;
        if (amount == 0) return;
        bytes[] memory inputs = new bytes[](1);
        inputs[0] = abi.encode(hook.poolKeyOf(coin), !hook.configOf(coin).quoteIs0, amount, who);
        vm.startPrank(who);
        IERC20(coin).approve(address(aff), amount);
        try aff.trade(coin, _who(link), coin, amount, "", inputs, block.timestamp) {
            ++trades;
        } catch {}
        vm.stopPrank();
    }

    /// @dev Someone sends money to the contract by mistake or on purpose: it must not change anybody's books.
    function strayUsdc(uint256 amount) external {
        usdc.mint(address(aff), bound(amount, 1, 100e6));
    }
}

contract AffiliateInvariantTest is CaissonBase {
    CaissonAffiliate aff;
    HeldSwapRouter held;
    AffiliateHandler handler;
    address[] coins;
    address[] people;

    function setUp() public override {
        super.setUp();
        held = new HeldSwapRouter(manager);
        aff = new CaissonAffiliate(launcher, hook, ISwapRouter(address(held)));
        coins.push(_launchSimple(NATIVE));
        CaissonLauncher.LaunchParams memory p = _params(NATIVE);
        (p.taxBps, p.dividend, p.holderBps, p.burnBps) = (500, true, 4_000, 1_000);
        coins.push(_launch(creator, p));
        coins.push(_launchSimple(address(usdc)));
        address second = makeAddr("second creator");
        people.push(alice);
        people.push(bob);
        people.push(carol);
        people.push(makeAddr("dave"));
        people.push(creator);
        people.push(second);
        handler = new AffiliateHandler(aff, held, usdc, coins, people, [creator, second]);
        targetContract(address(handler));
        // start open, so even a short run has credited trades
        for (uint256 i; i < coins.length; ++i) handler.open(i, 3_000);
    }

    /// @dev What is booked to affiliates equals the sum of what each of them can claim.
    function invariant_owedIsTheSumOfEarnings() public view {
        for (uint256 i; i < coins.length; ++i) {
            uint256 sum;
            for (uint256 j; j < people.length; ++j) sum += aff.earned(coins[i], people[j]);
            (,,,, uint256 owed) = aff.offers(coins[i]);
            assertEq(sum, owed);
        }
    }

    /// @dev Every coin can always pay its affiliates, even when nobody has collected from the hook yet.
    function invariant_everyCoinCoversItsAffiliates() public view {
        for (uint256 i; i < coins.length; ++i) {
            (,,, uint256 pot, uint256 owed) = aff.offers(coins[i]);
            uint256 waiting = aff.isOpen(coins[i]) ? hook.creatorFees(coins[i]) : 0;
            assertGe(pot + waiting, owed);
        }
    }

    /// @dev The contract really holds the pots: OKB to the wei, USDC at least (stray transfers stay unbooked).
    function invariant_moneyMatchesTheBooks() public view {
        (,,, uint256 a,) = aff.offers(coins[0]);
        (,,, uint256 b,) = aff.offers(coins[1]);
        (,,, uint256 c,) = aff.offers(coins[2]);
        assertEq(address(aff).balance, a + b);
        assertGe(usdc.balanceOf(address(aff)), c);
    }

    /// @dev Trades never leave coins in the affiliate contract.
    function invariant_holdsNoCoins() public view {
        for (uint256 i; i < coins.length; ++i) assertEq(IERC20(coins[i]).balanceOf(address(aff)), 0);
    }

    /// @dev After any sequence everybody can take their money out and nothing booked stays behind.
    function afterInvariant() public {
        for (uint256 j; j < people.length; ++j) {
            vm.prank(people[j]);
            aff.claim(coins);
        }
        for (uint256 i; i < coins.length; ++i) {
            (address owner,,,,) = aff.offers(coins[i]);
            vm.prank(owner);
            aff.withdraw(coins[i]);
            (,,, uint256 pot, uint256 owed) = aff.offers(coins[i]);
            assertEq(pot, 0);
            assertEq(owed, 0);
        }
        assertEq(address(aff).balance, 0);
    }
}
