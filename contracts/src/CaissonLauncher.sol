// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {ReentrancyGuardTransient} from "@openzeppelin/contracts/utils/ReentrancyGuardTransient.sol";
import {Ownable, Ownable2Step} from "@openzeppelin/contracts/access/Ownable2Step.sol";
import {Math} from "@openzeppelin/contracts/utils/math/Math.sol";
import {IPoolManager} from "v4-core/src/interfaces/IPoolManager.sol";
import {IHooks} from "v4-core/src/interfaces/IHooks.sol";
import {IUnlockCallback} from "v4-core/src/interfaces/callback/IUnlockCallback.sol";
import {PoolKey} from "v4-core/src/types/PoolKey.sol";
import {PoolId, PoolIdLibrary} from "v4-core/src/types/PoolId.sol";
import {Currency} from "v4-core/src/types/Currency.sol";
import {BalanceDelta} from "v4-core/src/types/BalanceDelta.sol";
import {TickMath} from "v4-core/src/libraries/TickMath.sol";
import {FullMath} from "v4-core/src/libraries/FullMath.sol";
import {FixedPoint96} from "v4-core/src/libraries/FixedPoint96.sol";
import {SqrtPriceMath} from "v4-core/src/libraries/SqrtPriceMath.sol";
import {CaissonHook} from "./CaissonHook.sol";
import {CaissonTokenDeployer} from "./CaissonTokenDeployer.sol";

/// @title CaissonLauncher
/// @notice One-transaction coin launches on X Layer. The whole 1,000,000,000 supply becomes one single-sided
///         Uniswap v4 position (quote = native OKB or USDC) that starts at the chosen market cap and is locked
///         forever: this contract has no way to remove liquidity. Launching is free; the creator only pays gas
///         and, optionally, a tax-free first buy capped per market-cap tier.
///
///         Each coin picks at launch, and can never change: its trade tax (1% to 5%), standard or dividend coin
///         (holders / burn / creator split of the tax), and the anti-sniper switch.
///
///         The CAISSON platform share of the tax is read at launch and locked into that coin. The admin can change
///         the share for FUTURE launches only, never above 20% of the tax; an increase takes effect 48 hours after
///         it is scheduled (a decrease is immediate). Coins already launched are never affected.
/// @dev Single-sided position: if the token is currency0 the range is [start, max] and the pool opens at its
///      lower edge (all token0); if the token is currency1 the range is [min, start] and the pool opens at its
///      upper edge (all token1). Either way it behaves like x*y=k with a virtual quote reserve equal to the
///      starting market cap. The start price is rounded to the tick spacing (at most ~2% off the tier).
contract CaissonLauncher is IUnlockCallback, ReentrancyGuardTransient, Ownable2Step {
    using SafeERC20 for IERC20;
    using PoolIdLibrary for PoolKey;

    /// @notice Starting market caps and first-buy caps of one quote asset, in its own units. Tier 0 is the low
    ///         market cap (about $3,000), tier 1 the high one (about $5,000).
    struct QuoteConfig {
        bool enabled;
        uint128 startMcapLow;
        uint128 startMcapHigh;
        uint128 maxFirstBuyLow;
        uint128 maxFirstBuyHigh;
    }

    struct LaunchParams {
        string name;
        string symbol;
        string metadataURI;
        /// address(0) = native OKB.
        address quote;
        /// 0 = low starting market cap, 1 = high.
        uint8 tier;
        /// 100 to 500 in steps of 100 (1% to 5%).
        uint16 taxBps;
        bool dividend;
        /// Dividend coins only: holders' and burn parts of the tax left after the platform share (bps of it).
        uint16 holderBps;
        uint16 burnBps;
        bool antiSnipe;
        /// Optional tax-free first buy in the quote asset (native: send it as msg.value).
        uint256 firstBuy;
    }

    enum Action {
        ADD,
        BUY
    }

    uint256 public constant TOTAL_SUPPLY = 1_000_000_000e18;
    uint16 public constant MIN_TAX_BPS = 100;
    uint16 public constant MAX_TAX_BPS = 500;
    uint16 public constant MAX_PLATFORM_BPS = 2_000;
    uint256 public constant SHARE_DELAY = 48 hours;
    uint256 public constant MAX_NAME_BYTES = 32;
    uint256 public constant MAX_SYMBOL_BYTES = 10;
    uint256 public constant MAX_URI_BYTES = 256;
    uint24 public constant LP_FEE = 0;
    int24 public constant TICK_SPACING = 200;
    int24 public constant TICK_LOWER = -887200; // TickMath.MIN_TICK rounded to the spacing
    int24 public constant TICK_UPPER = 887200; // TickMath.MAX_TICK rounded to the spacing
    address public constant BURN = 0x000000000000000000000000000000000000dEaD;

    IPoolManager public immutable poolManager;
    CaissonTokenDeployer public immutable tokenDeployer;

    /// @notice The CAISSON hook (set once; its address depends on this contract's address).
    CaissonHook public hook;
    /// @notice Receiver of the platform share.
    address public treasury;
    /// @notice The only address allowed to run buyback-and-burn for dividend coins (the CAISSON server).
    address public keeper;
    /// @notice When true, new launches are refused. Trading and claims on existing coins never stop.
    bool public launchesPaused;
    /// @notice Platform share of the tax (bps of the tax) that new launches lock in.
    uint16 public platformShareBps;
    /// @notice Scheduled higher share and when it takes effect (0 = nothing scheduled).
    uint16 public pendingShareBps;
    uint64 public pendingShareAt;
    /// @notice Optional extra address with no dividend shares in new dividend coins (e.g. a lock contract).
    address public extraExcluded;

    mapping(address quote => QuoteConfig) internal _quotes;
    /// @notice Who receives each coin's creator tax.
    mapping(address token => address) public creatorOf;
    /// @notice True for every coin launched here.
    mapping(address token => bool) public isCaisson;
    uint256 public launchCount;

    event Launched(
        address indexed token,
        address indexed creator,
        bytes32 indexed poolId,
        address quote,
        string name,
        string symbol,
        string metadataURI,
        uint256 startMarketCap,
        uint256 firstBuy
    );
    event LaunchTerms(
        address indexed token,
        uint16 taxBps,
        uint16 platformBps,
        bool dividend,
        uint16 holderBps,
        uint16 burnBps,
        bool antiSnipe
    );
    event CreatorChanged(address indexed token, address indexed previous, address indexed next);
    event PlatformShareChanged(uint16 bps);
    event PlatformShareScheduled(uint16 bps, uint64 effectiveAt);
    event PlatformShareCancelled(uint16 bps);
    event QuoteSet(
        address indexed quote,
        bool enabled,
        uint128 mcapLow,
        uint128 mcapHigh,
        uint128 firstBuyLow,
        uint128 firstBuyHigh
    );
    event TreasurySet(address treasury);
    event KeeperSet(address keeper);
    event LaunchesPausedSet(bool paused);
    event ExtraExcludedSet(address account);

    error AlreadyInitialised();
    error NotInitialised();
    error NotPoolManager();
    error ZeroAddress();
    error Paused();
    error BadName();
    error BadSymbol();
    error BadURI();
    error QuoteNotAllowed(address quote);
    error BadTier(uint8 tier);
    error BadTax(uint16 taxBps);
    error BadSplit();
    error BadValue();
    error FirstBuyTooLarge(uint256 amount, uint256 max);
    error ShareTooHigh(uint16 bps);
    error BadQuoteConfig();
    error OnlyCreator();
    error RefundFailed();

    constructor(IPoolManager pm, address owner_, address treasury_) Ownable(owner_) {
        if (address(pm) == address(0) || treasury_ == address(0)) revert ZeroAddress();
        poolManager = pm;
        treasury = treasury_;
        tokenDeployer = new CaissonTokenDeployer();
        emit TreasurySet(treasury_);
    }

    /// @notice One-time wiring: the hook is deployed after this contract.
    function initialize(CaissonHook hook_) external onlyOwner {
        if (address(hook) != address(0)) revert AlreadyInitialised();
        if (address(hook_) == address(0)) revert ZeroAddress();
        hook = hook_;
    }

    // ------------------------------------------------------------------ views

    /// @notice Starting market cap and first-buy cap settings of a quote asset.
    function quoteConfig(address quote) external view returns (QuoteConfig memory) {
        return _quotes[quote];
    }

    /// @notice The platform share a launch right now would lock in (bps of the tax).
    function currentPlatformShare() public view returns (uint16) {
        if (pendingShareAt != 0 && block.timestamp >= pendingShareAt) return pendingShareBps;
        return platformShareBps;
    }

    /// @notice The pool key a coin gets with `quote`.
    function poolKeyFor(address token, address quote) public view returns (PoolKey memory key) {
        (address c0, address c1) = token < quote ? (token, quote) : (quote, token);
        key = PoolKey({
            currency0: Currency.wrap(c0),
            currency1: Currency.wrap(c1),
            fee: LP_FEE,
            tickSpacing: TICK_SPACING,
            hooks: IHooks(address(hook))
        });
    }

    // ------------------------------------------------------------------ launch

    /// @notice Launches a coin straight into its locked Uniswap v4 pool; the caller becomes the creator.
    function launch(LaunchParams calldata p) external payable nonReentrant returns (address token, bytes32 poolId) {
        if (address(hook) == address(0)) revert NotInitialised();
        if (launchesPaused) revert Paused();
        (uint256 mcap, uint16 platformBps) = _check(p);

        token = p.dividend
            ? tokenDeployer.deployDividend(p.name, p.symbol, p.metadataURI, address(hook), _excluded())
            : tokenDeployer.deployStandard(p.name, p.symbol, p.metadataURI);
        creatorOf[token] = msg.sender;
        isCaisson[token] = true;
        unchecked {
            ++launchCount;
        }

        PoolKey memory key = poolKeyFor(token, p.quote);
        bool tokenIs0 = Currency.unwrap(key.currency0) == token;
        hook.registerPool(
            key,
            CaissonHook.PoolConfig({
                token: token,
                quote: p.quote,
                quoteIs0: !tokenIs0,
                dividend: p.dividend,
                antiSnipe: p.antiSnipe,
                taxBps: p.taxBps,
                platformBps: platformBps,
                holderBps: p.holderBps,
                burnBps: p.burnBps,
                launchedAt: uint40(block.timestamp)
            })
        );
        _openPool(key, token, tokenIs0, mcap);

        // Announced before the first buy, so indexers know the coin before they see its first trade.
        poolId = PoolId.unwrap(key.toId());
        emit Launched(token, msg.sender, poolId, p.quote, p.name, p.symbol, p.metadataURI, mcap, p.firstBuy);
        emit LaunchTerms(token, p.taxBps, platformBps, p.dividend, p.holderBps, p.burnBps, p.antiSnipe);

        if (p.firstBuy != 0) _firstBuy(key, tokenIs0, p.quote, p.firstBuy);
    }

    /// @notice Moves the creator role (and future creator-tax claims) of `token` to `next`. Only the creator.
    function setCreator(address token, address next) external {
        address current = creatorOf[token];
        if (msg.sender != current) revert OnlyCreator();
        if (next == address(0)) revert ZeroAddress();
        creatorOf[token] = next;
        emit CreatorChanged(token, current, next);
    }

    /// @dev Validates the request and returns the starting market cap and the platform share to lock in.
    function _check(LaunchParams calldata p) internal returns (uint256 mcap, uint16 platformBps) {
        uint256 nameLen = bytes(p.name).length;
        uint256 symbolLen = bytes(p.symbol).length;
        if (nameLen == 0 || nameLen > MAX_NAME_BYTES) revert BadName();
        if (symbolLen == 0 || symbolLen > MAX_SYMBOL_BYTES) revert BadSymbol();
        if (bytes(p.metadataURI).length > MAX_URI_BYTES) revert BadURI();

        QuoteConfig memory qc = _quotes[p.quote];
        if (!qc.enabled) revert QuoteNotAllowed(p.quote);
        if (p.tier > 1) revert BadTier(p.tier);
        mcap = p.tier == 0 ? qc.startMcapLow : qc.startMcapHigh;
        uint256 maxBuy = p.tier == 0 ? qc.maxFirstBuyLow : qc.maxFirstBuyHigh;
        if (p.firstBuy > maxBuy) revert FirstBuyTooLarge(p.firstBuy, maxBuy);
        if (msg.value != (p.quote == address(0) ? p.firstBuy : 0)) revert BadValue();

        if (p.taxBps < MIN_TAX_BPS || p.taxBps > MAX_TAX_BPS || p.taxBps % 100 != 0) revert BadTax(p.taxBps);
        if (p.dividend) {
            if (p.holderBps == 0 || uint256(p.holderBps) + p.burnBps > 10_000) revert BadSplit();
        } else if (p.holderBps != 0 || p.burnBps != 0) {
            revert BadSplit();
        }

        _settleShare();
        platformBps = platformShareBps;
    }

    /// @dev Places the whole supply as the locked single-sided position; rounding dust is burned, never kept.
    function _openPool(PoolKey memory key, address token, bool tokenIs0, uint256 mcap) internal {
        (int24 tickLower, int24 tickUpper, uint160 sqrtStart) = _range(mcap, tokenIs0);
        uint128 liquidity = _liquidityFor(tickLower, tickUpper, tokenIs0, TOTAL_SUPPLY);
        poolManager.initialize(key, sqrtStart);
        poolManager.unlock(
            abi.encode(Action.ADD, key, tokenIs0, tickLower, tickUpper, liquidity, address(0), uint256(0))
        );
        uint256 dust = IERC20(token).balanceOf(address(this));
        if (dust != 0) IERC20(token).safeTransfer(BURN, dust);
    }

    /// @dev Addresses with no dividend shares in a new dividend coin (the coin adds the launcher and the hook).
    function _excluded() internal view returns (address[] memory list) {
        address extra = extraExcluded;
        list = new address[](extra == address(0) ? 2 : 3);
        list[0] = address(poolManager);
        list[1] = BURN;
        if (extra != address(0)) list[2] = extra;
    }

    /// @dev The creator's first buy, in the launch transaction (nobody can trade before it). Tax free (the hook
    ///      exempts this contract) and not subject to the anti-sniper rule; capped per tier in the quote asset.
    function _firstBuy(PoolKey memory key, bool tokenIs0, address quote, uint256 amount) internal {
        if (quote != address(0)) IERC20(quote).safeTransferFrom(msg.sender, address(this), amount);
        poolManager.unlock(abi.encode(Action.BUY, key, tokenIs0, int24(0), int24(0), uint128(0), msg.sender, amount));
        // Anything the swap did not use (it cannot run out of tokens within the cap) goes back.
        if (quote == address(0)) {
            uint256 left = address(this).balance;
            if (left != 0) {
                (bool ok,) = msg.sender.call{value: left}("");
                if (!ok) revert RefundFailed();
            }
        } else {
            uint256 left = IERC20(quote).balanceOf(address(this));
            if (left != 0) IERC20(quote).safeTransfer(msg.sender, left);
        }
    }

    /// @inheritdoc IUnlockCallback
    /// @dev Only reachable from this contract's own unlock calls (the PoolManager only calls back the caller of
    ///      unlock). ADD places the locked position; BUY swaps the creator's quote for coins.
    function unlockCallback(bytes calldata data) external returns (bytes memory) {
        if (msg.sender != address(poolManager)) revert NotPoolManager();
        (
            Action action,
            PoolKey memory key,
            bool tokenIs0,
            int24 tickLower,
            int24 tickUpper,
            uint128 liquidity,
            address to,
            uint256 amount
        ) = abi.decode(data, (Action, PoolKey, bool, int24, int24, uint128, address, uint256));

        if (action == Action.ADD) {
            (BalanceDelta delta,) = poolManager.modifyLiquidity(
                key,
                IPoolManager.ModifyLiquidityParams({
                    tickLower: tickLower,
                    tickUpper: tickUpper,
                    liquidityDelta: int256(uint256(liquidity)),
                    salt: bytes32(0)
                }),
                ""
            );
            _pay(key.currency0, delta.amount0());
            _pay(key.currency1, delta.amount1());
        } else {
            // Buy = quote in. zeroForOne when the quote is currency0, i.e. when the token is currency1.
            bool zeroForOne = !tokenIs0;
            BalanceDelta delta = poolManager.swap(
                key,
                IPoolManager.SwapParams({
                    zeroForOne: zeroForOne,
                    amountSpecified: -int256(amount),
                    sqrtPriceLimitX96: zeroForOne ? TickMath.MIN_SQRT_PRICE + 1 : TickMath.MAX_SQRT_PRICE - 1
                }),
                ""
            );
            (int128 quoteDelta, int128 tokenDelta) =
                tokenIs0 ? (delta.amount1(), delta.amount0()) : (delta.amount0(), delta.amount1());
            _pay(tokenIs0 ? key.currency1 : key.currency0, quoteDelta);
            if (tokenDelta > 0) {
                poolManager.take(tokenIs0 ? key.currency0 : key.currency1, to, uint256(uint128(tokenDelta)));
            }
        }
        return "";
    }

    function _pay(Currency currency, int128 amount) internal {
        if (amount >= 0) return;
        uint256 owed = uint256(uint128(-amount));
        poolManager.sync(currency);
        if (currency.isAddressZero()) {
            poolManager.settle{value: owed}();
        } else {
            IERC20(Currency.unwrap(currency)).safeTransfer(address(poolManager), owed);
            poolManager.settle();
        }
    }

    /// @dev Range and opening price for a single-sided token position starting at `mcap` for the whole supply.
    function _range(uint256 mcap, bool tokenIs0)
        internal
        pure
        returns (int24 tickLower, int24 tickUpper, uint160 sqrtStart)
    {
        // Raw price is currency1 per currency0: quote per token when the token is currency0, else tokens per quote.
        uint256 ratioX192 =
            tokenIs0 ? FullMath.mulDiv(mcap, 1 << 192, TOTAL_SUPPLY) : FullMath.mulDiv(TOTAL_SUPPLY, 1 << 192, mcap);
        int24 tick = TickMath.getTickAtSqrtPrice(uint160(Math.sqrt(ratioX192)));
        // Round toward -infinity to the spacing.
        int24 edge = tick / TICK_SPACING * TICK_SPACING;
        if (tick < 0 && tick % TICK_SPACING != 0) edge -= TICK_SPACING;
        if (tokenIs0) {
            (tickLower, tickUpper) = (edge, TICK_UPPER);
        } else {
            (tickLower, tickUpper) = (TICK_LOWER, edge);
        }
        sqrtStart = TickMath.getSqrtPriceAtTick(edge);
    }

    /// @dev Largest liquidity whose (rounded-up) token amount fits `amount`.
    function _liquidityFor(int24 tickLower, int24 tickUpper, bool tokenIs0, uint256 amount)
        internal
        pure
        returns (uint128 l)
    {
        uint160 sqrtA = TickMath.getSqrtPriceAtTick(tickLower);
        uint160 sqrtB = TickMath.getSqrtPriceAtTick(tickUpper);
        uint256 lu = tokenIs0
            ? FullMath.mulDiv(amount, FullMath.mulDiv(sqrtA, sqrtB, FixedPoint96.Q96), sqrtB - sqrtA)
            : FullMath.mulDiv(amount, FixedPoint96.Q96, sqrtB - sqrtA);
        if (lu > type(uint128).max) lu = type(uint128).max;
        l = uint128(lu);
        while (
            (tokenIs0
                        ? SqrtPriceMath.getAmount0Delta(sqrtA, sqrtB, l, true)
                        : SqrtPriceMath.getAmount1Delta(sqrtA, sqrtB, l, true)) > amount
        ) {
            --l;
        }
    }

    // ------------------------------------------------------------------ platform share (admin, future launches)

    /// @notice Sets the platform share for FUTURE launches (bps of the tax, at most 2,000 = 20%). A lower value
    ///         applies at once and cancels any scheduled increase; a higher one takes effect after 48 hours.
    function setPlatformShare(uint16 bps) external onlyOwner {
        if (bps > MAX_PLATFORM_BPS) revert ShareTooHigh(bps);
        _settleShare();
        if (bps <= platformShareBps) {
            if (pendingShareAt != 0) emit PlatformShareCancelled(pendingShareBps);
            (pendingShareBps, pendingShareAt) = (0, 0);
            platformShareBps = bps;
            emit PlatformShareChanged(bps);
        } else {
            uint64 at = uint64(block.timestamp + SHARE_DELAY);
            (pendingShareBps, pendingShareAt) = (bps, at);
            emit PlatformShareScheduled(bps, at);
        }
    }

    /// @notice Cancels a scheduled increase that has not taken effect yet.
    function cancelPlatformShare() external onlyOwner {
        _settleShare();
        if (pendingShareAt == 0) return;
        emit PlatformShareCancelled(pendingShareBps);
        (pendingShareBps, pendingShareAt) = (0, 0);
    }

    /// @dev Applies a scheduled increase once its time has come.
    function _settleShare() internal {
        uint64 at = pendingShareAt;
        if (at == 0 || block.timestamp < at) return;
        uint16 bps = pendingShareBps;
        platformShareBps = bps;
        (pendingShareBps, pendingShareAt) = (0, 0);
        emit PlatformShareChanged(bps);
    }

    // ------------------------------------------------------------------ other admin settings (future launches)

    /// @notice Allows or refuses a quote asset for new launches and sets its market caps and first-buy caps.
    function setQuote(
        address quote,
        bool enabled,
        uint128 mcapLow,
        uint128 mcapHigh,
        uint128 firstBuyLow,
        uint128 firstBuyHigh
    ) external onlyOwner {
        if (enabled && (mcapLow == 0 || mcapHigh < mcapLow)) revert BadQuoteConfig();
        _quotes[quote] = QuoteConfig({
            enabled: enabled,
            startMcapLow: mcapLow,
            startMcapHigh: mcapHigh,
            maxFirstBuyLow: firstBuyLow,
            maxFirstBuyHigh: firstBuyHigh
        });
        emit QuoteSet(quote, enabled, mcapLow, mcapHigh, firstBuyLow, firstBuyHigh);
    }

    function setTreasury(address treasury_) external onlyOwner {
        if (treasury_ == address(0)) revert ZeroAddress();
        treasury = treasury_;
        emit TreasurySet(treasury_);
    }

    function setKeeper(address keeper_) external onlyOwner {
        keeper = keeper_;
        emit KeeperSet(keeper_);
    }

    function setLaunchesPaused(bool paused) external onlyOwner {
        launchesPaused = paused;
        emit LaunchesPausedSet(paused);
    }

    function setExtraExcluded(address account) external onlyOwner {
        extraExcluded = account;
        emit ExtraExcludedSet(account);
    }
}
