// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {CaissonHook} from "./CaissonHook.sol";
import {CaissonLauncher} from "./CaissonLauncher.sol";

interface ISwapRouter {
    function execute(bytes calldata commands, bytes[] calldata inputs, uint256 deadline) external payable;
}

/// @title CAISSON affiliate
/// @notice Lets a creator share 10 to 50% of their own trade tax with whoever brings traders to the coin.
///         It sits beside the launch contracts and changes nothing in them: the creator hands the creator role of
///         one coin to this contract, keeps control of it here, and can take the role back at any time.
///
///         A trade made through `trade` runs on Uniswap's router as usual. This contract reads the coin's creator
///         tax before and after, so the affiliate's part is a share of exactly what that trade paid. The trader
///         pays nothing extra. Trades made elsewhere pay the creator in full.
/// @dev No owner, no fee for CAISSON, no upgrade. Trades never leave coins or money here: the router pays the
///      trader directly. The only balances held are creator tax already collected from the hook.
contract CaissonAffiliate is ReentrancyGuard {
    using SafeERC20 for IERC20;

    struct Offer {
        address owner; // the creator who opened it; keeps the rest of the tax and the right to close
        uint16 bps; // share of the creator's tax
        address quote; // what the coin's tax is paid in (0 = OKB)
        uint256 pot; // creator tax collected from the hook and not paid out yet
        uint256 owed; // part of the creator tax that belongs to affiliates and is not paid out yet
    }

    uint16 public constant MIN_BPS = 1_000;
    uint16 public constant MAX_BPS = 5_000;
    address internal constant NATIVE = address(0);

    CaissonLauncher public immutable launcher;
    CaissonHook public immutable hook;
    ISwapRouter public immutable router;
    address public immutable poolManager;

    mapping(address coin => Offer) public offers;
    /// @notice Unclaimed earnings of an affiliate, in the coin's quote asset.
    mapping(address coin => mapping(address affiliate => uint256)) public earned;
    /// @notice Who brought a trader to a coin. Set by the trader's first buy through a link, never replaced.
    mapping(address coin => mapping(address trader => address)) public broughtBy;

    event Opened(address indexed coin, address indexed owner, uint16 bps);
    event ShareChanged(address indexed coin, uint16 bps);
    event Closed(address indexed coin, address indexed owner);
    event Brought(address indexed coin, address indexed trader, address indexed affiliate);
    event Earned(address indexed coin, address indexed affiliate, address indexed trader, bool isBuy, uint256 amount);
    event Claimed(address indexed coin, address indexed affiliate, uint256 amount);
    event OwnerPaid(address indexed coin, address indexed owner, uint256 amount);

    error BadShare(uint16 bps);
    error OnlyCreator();
    error NotOpen();
    error BadValue();
    error PayFailed();
    error NotPoolManager();

    constructor(CaissonLauncher launcher_, CaissonHook hook_, ISwapRouter router_) {
        launcher = launcher_;
        hook = hook_;
        router = router_;
        poolManager = address(hook_.poolManager());
    }

    /// @dev OKB only arrives when creator tax is collected. A route that would leave a trader's OKB here reverts.
    receive() external payable {
        if (msg.sender != poolManager) revert NotPoolManager();
    }

    // ------------------------------------------------------------------ the creator

    /// @notice First of two steps: the coin's creator sets the share. The offer starts once the creator role is
    ///         moved here with `launcher.setCreator(coin, address(this))`.
    /// @dev Always call this right before the hand-over: the role goes back to the caller of the last `open`.
    function open(address coin, uint16 bps) external {
        if (launcher.creatorOf(coin) != msg.sender) revert OnlyCreator();
        _checkShare(bps);
        Offer storage o = offers[coin];
        (o.owner, o.bps, o.quote) = (msg.sender, bps, hook.configOf(coin).quote);
        emit Opened(coin, msg.sender, bps);
    }

    /// @notice Changes the share for trades from now on. Earnings already booked stay as they are.
    function setShare(address coin, uint16 bps) external {
        _onlyOwner(coin);
        if (!isOpen(coin)) revert NotOpen();
        _checkShare(bps);
        offers[coin].bps = bps;
        emit ShareChanged(coin, bps);
    }

    /// @notice Pays the creator their part of the tax collected so far.
    function withdraw(address coin) external nonReentrant returns (uint256 amount) {
        _onlyOwner(coin);
        _collect(coin);
        amount = _payOwner(coin);
    }

    /// @notice Ends the offer: pays the creator their part and gives the creator role back. Affiliates can still
    ///         claim what they earned.
    function close(address coin) external nonReentrant returns (uint256 amount) {
        _onlyOwner(coin);
        if (!isOpen(coin)) revert NotOpen();
        _collect(coin);
        launcher.setCreator(coin, msg.sender);
        emit Closed(coin, msg.sender);
        amount = _payOwner(coin);
    }

    // ------------------------------------------------------------------ traders

    /// @notice Trades through Uniswap's router and books the affiliate's part of the creator tax.
    /// @param coin The CAISSON coin being bought or sold.
    /// @param affiliate Whose link the trader came through (0 if none). The first one used for a buy stays.
    /// @param pay What the trader pays with: 0 for OKB, a token for a buy, or the coin itself for a sell.
    /// @param amount How much of it. Tokens need an allowance for this contract of that amount.
    /// @param commands Router commands that spend what the router holds and pay the trader by address.
    function trade(
        address coin,
        address affiliate,
        address pay,
        uint256 amount,
        bytes calldata commands,
        bytes[] calldata inputs,
        uint256 deadline
    ) external payable nonReentrant {
        if (msg.value != (pay == NATIVE ? amount : 0)) revert BadValue();
        bool isBuy = pay != coin;
        address to = _affiliateOf(coin, msg.sender, affiliate, isBuy);
        if (pay != NATIVE) IERC20(pay).safeTransferFrom(msg.sender, address(router), amount);

        uint256 before = hook.creatorFees(coin);
        router.execute{value: msg.value}(commands, inputs, deadline);
        if (to == address(0)) return;

        Offer storage o = offers[coin];
        uint256 part = ((hook.creatorFees(coin) - before) * o.bps) / 10_000;
        if (part == 0) return;
        o.owed += part;
        earned[coin][to] += part;
        emit Earned(coin, to, msg.sender, isBuy, part);
    }

    // ------------------------------------------------------------------ affiliates

    /// @notice Pays the caller what they earned on these coins.
    function claim(address[] calldata coins) external nonReentrant {
        for (uint256 i; i < coins.length; ++i) {
            address coin = coins[i];
            uint256 amount = earned[coin][msg.sender];
            if (amount == 0) continue;
            Offer storage o = offers[coin];
            if (o.pot < amount) _collect(coin);
            earned[coin][msg.sender] = 0;
            o.owed -= amount;
            o.pot -= amount;
            emit Claimed(coin, msg.sender, amount);
            _pay(o.quote, msg.sender, amount);
        }
    }

    // ------------------------------------------------------------------ views

    /// @notice True while this contract holds the coin's creator role, which is what an open offer means.
    function isOpen(address coin) public view returns (bool) {
        return launcher.creatorOf(coin) == address(this);
    }

    /// @notice What the creator can withdraw now.
    function ownerBalance(address coin) external view returns (uint256) {
        Offer storage o = offers[coin];
        return o.pot + (isOpen(coin) ? hook.creatorFees(coin) : 0) - o.owed;
    }

    // ------------------------------------------------------------------ internals

    function _checkShare(uint16 bps) internal pure {
        if (bps < MIN_BPS || bps > MAX_BPS) revert BadShare(bps);
    }

    function _onlyOwner(address coin) internal view {
        if (offers[coin].owner != msg.sender) revert OnlyCreator();
    }

    /// @dev Nobody earns from their own trades or from the creator's offer as its creator; such a link is ignored
    ///      and the trade goes on.
    function _affiliateOf(address coin, address trader, address link, bool isBuy) internal returns (address to) {
        if (!isOpen(coin)) return address(0);
        to = broughtBy[coin][trader];
        if (to != address(0)) return to == offers[coin].owner ? address(0) : to;
        if (!isBuy || link == address(0) || link == trader || link == offers[coin].owner) return address(0);
        broughtBy[coin][trader] = link;
        emit Brought(coin, trader, link);
        return link;
    }

    /// @dev Moves the coin's waiting creator tax from the hook into the pot, counted by what really arrived.
    function _collect(address coin) internal {
        if (!isOpen(coin)) return;
        Offer storage o = offers[coin];
        uint256 before = _balance(o.quote);
        hook.claimCreatorFees(coin);
        o.pot += _balance(o.quote) - before;
    }

    function _payOwner(address coin) internal returns (uint256 amount) {
        Offer storage o = offers[coin];
        amount = o.pot - o.owed;
        if (amount == 0) return 0;
        o.pot = o.owed;
        emit OwnerPaid(coin, msg.sender, amount);
        _pay(o.quote, msg.sender, amount);
    }

    function _balance(address quote) internal view returns (uint256) {
        return quote == NATIVE ? address(this).balance : IERC20(quote).balanceOf(address(this));
    }

    function _pay(address quote, address to, uint256 amount) internal {
        if (quote == NATIVE) {
            (bool ok,) = to.call{value: amount}("");
            if (!ok) revert PayFailed();
        } else {
            IERC20(quote).safeTransfer(to, amount);
        }
    }
}
