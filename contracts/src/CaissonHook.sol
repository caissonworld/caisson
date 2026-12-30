// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {SafeCast} from "@openzeppelin/contracts/utils/math/SafeCast.sol";
import {IHooks} from "v4-core/src/interfaces/IHooks.sol";
import {IPoolManager} from "v4-core/src/interfaces/IPoolManager.sol";
import {IUnlockCallback} from "v4-core/src/interfaces/callback/IUnlockCallback.sol";
import {Hooks} from "v4-core/src/libraries/Hooks.sol";
import {TickMath} from "v4-core/src/libraries/TickMath.sol";
import {PoolKey} from "v4-core/src/types/PoolKey.sol";
import {PoolId, PoolIdLibrary} from "v4-core/src/types/PoolId.sol";
import {Currency} from "v4-core/src/types/Currency.sol";
import {BalanceDelta} from "v4-core/src/types/BalanceDelta.sol";
import {BeforeSwapDelta, BeforeSwapDeltaLibrary, toBeforeSwapDelta} from "v4-core/src/types/BeforeSwapDelta.sol";
import {CaissonTax} from "./libraries/CaissonTax.sol";

interface ICaissonLauncherView {
    function creatorOf(address token) external view returns (address);
    function treasury() external view returns (address);
    function keeper() external view returns (address);
}

interface ICaissonDividend {
    function distribute(uint256 amount) external;
    function withdrawFor(address account) external returns (uint256);
}

/// @title CaissonHook
/// @notice Uniswap v4 hook on every CAISSON pool. Each coin has its own trade tax (1% to 5%, fixed at launch),
///         taken on buys and sells in the quote asset (native OKB or USDC), never in the coin, so the hook never
///         sells coins into the chart. The tax is split at the moment it is taken:
///         - platform: the CAISSON share locked into the coin at launch (0% to 20% of the tax);
///         - holders (dividend coins only): booked in the coin's dividend ledger, claimable by each holder;
///         - burn (dividend coins only): kept for buyback-and-burn, run by the CAISSON keeper;
///         - creator: the remainder.
///         Optional anti-sniper rule (the creator's switch at launch): during the first 2 minutes one transaction
///         can buy at most 1% of the supply from the pool.
/// @dev The tax is minted to the hook as ERC-6909 claims inside the PoolManager (no token transfer during the
///      swap, so a swap can never fail on the tax) and redeemed when someone claims. Return-delta mechanics as in
///      a flat-tax hook: when the quote is the specified side the tax comes off in beforeSwap, otherwise in
///      afterSwap. Only the launcher can create pools with this hook; its own first-buy swap is tax free.
contract CaissonHook is IHooks, IUnlockCallback {
    using PoolIdLibrary for PoolKey;

    /// @notice Terms of one coin, fixed at launch.
    struct PoolConfig {
        address token;
        address quote; // address(0) = native OKB
        bool quoteIs0;
        bool dividend;
        bool antiSnipe;
        uint16 taxBps;
        uint16 platformBps;
        uint16 holderBps;
        uint16 burnBps;
        uint40 launchedAt;
    }

    enum Action {
        PAY,
        BUYBACK
    }

    uint256 public constant SNIPE_WINDOW = 2 minutes;
    uint256 public constant SNIPE_MAX_TOKENS = 10_000_000e18; // 1% of the 1,000,000,000 supply
    uint24 public constant LP_FEE = 0;
    int24 public constant TICK_SPACING = 200;
    address public constant BURN = 0x000000000000000000000000000000000000dEaD;

    IPoolManager public immutable poolManager;
    address public immutable launcher;

    mapping(PoolId => PoolConfig) internal _pools;
    /// @notice Pool of each CAISSON coin.
    mapping(address token => PoolId) public poolOf;
    /// @notice Unclaimed creator tax per coin (in the coin's quote asset).
    mapping(address token => uint256) public creatorFees;
    /// @notice Holder tax booked per dividend coin and not yet paid out.
    mapping(address token => uint256) public holderReserve;
    /// @notice Burn tax per dividend coin waiting to be used for buyback-and-burn.
    mapping(address token => uint256) public burnReserve;
    /// @notice Unclaimed platform tax per quote asset (all coins).
    mapping(address quote => uint256) public platformFees;

    event PoolRegistered(address indexed token, PoolId indexed poolId, address indexed quote);
    /// @notice One per swap on an CAISSON pool. Amounts are the pool side of the swap (before the trader's tax);
    ///         the trader paid `quoteAmount + tax` on a buy and received `quoteAmount - tax` on a sell.
    ///         `sender` is the router; the trader is the transaction's sender.
    event Swapped(
        address indexed token, address indexed sender, bool isBuy, uint256 quoteAmount, uint256 tokenAmount, uint256 tax
    );
    event CreatorFeesClaimed(address indexed token, address indexed creator, uint256 amount);
    event PlatformFeesClaimed(address indexed quote, address indexed treasury, uint256 amount);
    event DividendClaimed(address indexed token, address indexed account, uint256 amount);
    event BuybackBurned(address indexed token, uint256 quoteSpent, uint256 tokensBurned);

    error NotPoolManager();
    error NotLauncher();
    error NotRegistered();
    error AlreadyRegistered();
    error BadPoolKey();
    error OnlyCreator();
    error NotAllowed();
    error NotDividendCoin();
    error SnipeLimit(uint256 bought, uint256 max);
    error AmountTooLarge();
    error Slippage(uint256 out, uint256 minOut);
    error HookNotImplemented();

    modifier onlyPoolManager() {
        if (msg.sender != address(poolManager)) revert NotPoolManager();
        _;
    }

    /// @dev Must be deployed at an address whose low 14 bits match getHookPermissions() (CREATE2 salt mining).
    constructor(IPoolManager pm, address launcher_) {
        poolManager = pm;
        launcher = launcher_;
        Hooks.validateHookPermissions(IHooks(address(this)), getHookPermissions());
    }

    /// @notice Hook flags: beforeInitialize, beforeSwap, afterSwap and both swap return deltas.
    function getHookPermissions() public pure returns (Hooks.Permissions memory p) {
        p.beforeInitialize = true;
        p.beforeSwap = true;
        p.afterSwap = true;
        p.beforeSwapReturnDelta = true;
        p.afterSwapReturnDelta = true;
    }

    /// @notice Registers a coin's pool and terms, right before the launcher initialises it. Only the launcher.
    function registerPool(PoolKey calldata key, PoolConfig calldata cfg) external {
        if (msg.sender != launcher) revert NotLauncher();
        address c0 = Currency.unwrap(key.currency0);
        address c1 = Currency.unwrap(key.currency1);
        bool shape = address(key.hooks) == address(this) && key.fee == LP_FEE && key.tickSpacing == TICK_SPACING
            && ((c0 == cfg.quote && c1 == cfg.token) || (c0 == cfg.token && c1 == cfg.quote));
        if (!shape || cfg.quoteIs0 != (c0 == cfg.quote)) revert BadPoolKey();
        PoolId id = key.toId();
        if (_pools[id].token != address(0)) revert AlreadyRegistered();
        _pools[id] = cfg;
        poolOf[cfg.token] = id;
        emit PoolRegistered(cfg.token, id, cfg.quote);
    }

    /// @notice Terms of a pool.
    function poolConfig(PoolId id) external view returns (PoolConfig memory) {
        return _pools[id];
    }

    /// @notice Terms of a coin.
    function configOf(address token) external view returns (PoolConfig memory) {
        return _pools[poolOf[token]];
    }

    /// @notice The pool key of a registered coin.
    function poolKeyOf(address token) public view returns (PoolKey memory) {
        PoolConfig memory c = _pools[poolOf[token]];
        if (c.token == address(0)) revert NotRegistered();
        return _keyOf(c);
    }

    // ------------------------------------------------------------------ hook callbacks

    /// @inheritdoc IHooks
    function beforeInitialize(address sender, PoolKey calldata key, uint160)
        external
        view
        onlyPoolManager
        returns (bytes4)
    {
        if (sender != launcher) revert NotLauncher();
        if (_pools[key.toId()].token == address(0)) revert NotRegistered();
        return IHooks.beforeInitialize.selector;
    }

    /// @inheritdoc IHooks
    function beforeSwap(address sender, PoolKey calldata key, IPoolManager.SwapParams calldata params, bytes calldata)
        external
        onlyPoolManager
        returns (bytes4, BeforeSwapDelta, uint24)
    {
        PoolConfig memory c = _pools[key.toId()];
        bool exactIn = params.amountSpecified < 0;
        // The launcher's first buy (inside the launch transaction) is tax free.
        if (sender == launcher || (exactIn == params.zeroForOne) != c.quoteIs0) {
            return (IHooks.beforeSwap.selector, BeforeSwapDeltaLibrary.ZERO_DELTA, 0);
        }
        // Quote is the specified side: exact-in buy (pays `amount`) or exact-out sell (receives `amount` net).
        uint256 amount = exactIn ? uint256(-params.amountSpecified) : uint256(params.amountSpecified);
        uint256 tax = exactIn ? CaissonTax.taxOf(amount, c.taxBps) : CaissonTax.taxOnNet(amount, c.taxBps);
        _collect(c, tax);
        return (IHooks.beforeSwap.selector, toBeforeSwapDelta(_i128(tax), 0), 0);
    }

    /// @inheritdoc IHooks
    function afterSwap(
        address sender,
        PoolKey calldata key,
        IPoolManager.SwapParams calldata params,
        BalanceDelta delta,
        bytes calldata
    ) external onlyPoolManager returns (bytes4, int128 hookDelta) {
        PoolId id = key.toId();
        PoolConfig memory c = _pools[id];
        bool isBuy = params.zeroForOne == c.quoteIs0;
        int128 q = c.quoteIs0 ? delta.amount0() : delta.amount1();
        int128 t = c.quoteIs0 ? delta.amount1() : delta.amount0();
        uint256 tax;
        if (sender != launcher) {
            bool exactIn = params.amountSpecified < 0;
            if ((exactIn == params.zeroForOne) == c.quoteIs0) {
                // Quote was the specified side: the tax was already taken in beforeSwap; same formula for the event.
                uint256 amount = exactIn ? uint256(-params.amountSpecified) : uint256(params.amountSpecified);
                tax = exactIn ? CaissonTax.taxOf(amount, c.taxBps) : CaissonTax.taxOnNet(amount, c.taxBps);
            } else if (exactIn ? q > 0 : q < 0) {
                // Quote is the unspecified side: exact-in sell (quote out) or exact-out buy (quote in).
                tax = exactIn ? CaissonTax.taxOf(_abs(q), c.taxBps) : CaissonTax.taxOnNet(_abs(q), c.taxBps);
                _collect(c, tax);
                hookDelta = _i128(tax);
            }
            if (isBuy && c.antiSnipe && block.timestamp < uint256(c.launchedAt) + SNIPE_WINDOW) {
                _checkSnipe(id, _abs(t));
            }
        }
        emit Swapped(c.token, sender, isBuy, _abs(q), _abs(t), tax);
        return (IHooks.afterSwap.selector, hookDelta);
    }

    /// @dev Adds `bought` to what this transaction already bought from the pool (transient storage, reset after
    ///      every transaction) and reverts above 1% of the supply.
    function _checkSnipe(PoolId id, uint256 bought) internal {
        bytes32 slot = keccak256(abi.encode(PoolId.unwrap(id), "caisson.snipe"));
        uint256 total;
        assembly ("memory-safe") {
            total := tload(slot)
        }
        total += bought;
        if (total > SNIPE_MAX_TOKENS) revert SnipeLimit(total, SNIPE_MAX_TOKENS);
        assembly ("memory-safe") {
            tstore(slot, total)
        }
    }

    /// @dev Mints the tax to the hook as ERC-6909 claims (balanced by the +tax hook delta) and books the split.
    function _collect(PoolConfig memory c, uint256 tax) internal {
        if (tax == 0) return;
        (uint256 platform, uint256 holders, uint256 burn, uint256 creator) =
            CaissonTax.split(tax, c.platformBps, c.holderBps, c.burnBps);
        if (platform != 0) platformFees[c.quote] += platform;
        if (creator != 0) creatorFees[c.token] += creator;
        if (burn != 0) burnReserve[c.token] += burn;
        poolManager.mint(address(this), Currency.wrap(c.quote).toId(), tax);
        if (holders != 0) {
            holderReserve[c.token] += holders;
            ICaissonDividend(c.token).distribute(holders);
        }
    }

    function _abs(int128 x) internal pure returns (uint256) {
        return x < 0 ? uint256(-int256(x)) : uint256(int256(x));
    }

    function _i128(uint256 x) internal pure returns (int128) {
        return SafeCast.toInt128(SafeCast.toInt256(x));
    }

    function _keyOf(PoolConfig memory c) internal view returns (PoolKey memory key) {
        (address c0, address c1) = c.quoteIs0 ? (c.quote, c.token) : (c.token, c.quote);
        key = PoolKey({
            currency0: Currency.wrap(c0),
            currency1: Currency.wrap(c1),
            fee: LP_FEE,
            tickSpacing: TICK_SPACING,
            hooks: IHooks(address(this))
        });
    }

    // ------------------------------------------------------------------ payouts

    /// @notice Pays a coin's accrued creator tax to its current creator. Only that creator.
    function claimCreatorFees(address token) external returns (uint256 amount) {
        PoolConfig memory c = _pools[poolOf[token]];
        if (c.token == address(0)) revert NotRegistered();
        address creator = ICaissonLauncherView(launcher).creatorOf(token);
        if (msg.sender != creator) revert OnlyCreator();
        amount = creatorFees[token];
        if (amount == 0) return 0;
        creatorFees[token] = 0;
        _pay(c.quote, creator, amount);
        emit CreatorFeesClaimed(token, creator, amount);
    }

    /// @notice Pays the accrued platform tax in `quote` to the CAISSON treasury. Anyone can trigger it.
    function claimPlatformFees(address quote) external returns (uint256 amount) {
        amount = platformFees[quote];
        if (amount == 0) return 0;
        platformFees[quote] = 0;
        address to = ICaissonLauncherView(launcher).treasury();
        _pay(quote, to, amount);
        emit PlatformFeesClaimed(quote, to, amount);
    }

    /// @notice Pays the caller's unclaimed dividend of a dividend coin, in the coin's quote asset.
    /// @dev Per-holder rounding can ask for a unit more than was booked overall; the payout is capped at the
    ///      booked reserve so the last claim never fails (it may lose that dust).
    function claimDividends(address token) external returns (uint256 amount) {
        PoolConfig memory c = _pools[poolOf[token]];
        if (c.token == address(0)) revert NotRegistered();
        if (!c.dividend) revert NotDividendCoin();
        amount = ICaissonDividend(token).withdrawFor(msg.sender);
        uint256 reserve = holderReserve[token];
        if (amount > reserve) amount = reserve;
        if (amount == 0) return 0;
        holderReserve[token] = reserve - amount;
        _pay(c.quote, msg.sender, amount);
        emit DividendClaimed(token, msg.sender, amount);
    }

    /// @notice Spends `amount` of a dividend coin's burn reserve to buy the coin back and send it to the burn
    ///         address. Only the CAISSON keeper, with a minimum output against price moves. Not the creator: a
    ///         creator could buy just before and sell just after their own buyback in one transaction and take
    ///         the reserve's value for themselves.
    function buybackAndBurn(address token, uint256 amount, uint256 minOut) external returns (uint256 burned) {
        PoolId id = poolOf[token];
        PoolConfig memory c = _pools[id];
        if (c.token == address(0)) revert NotRegistered();
        if (msg.sender != ICaissonLauncherView(launcher).keeper()) revert NotAllowed();
        uint256 reserve = burnReserve[token];
        if (amount == 0 || amount > reserve) revert AmountTooLarge();
        burnReserve[token] = reserve - amount;
        burned = abi.decode(poolManager.unlock(abi.encode(Action.BUYBACK, id, c.quote, BURN, amount)), (uint256));
        if (burned < minOut) revert Slippage(burned, minOut);
    }

    function _pay(address quote, address to, uint256 amount) internal {
        poolManager.unlock(abi.encode(Action.PAY, PoolId.wrap(bytes32(0)), quote, to, amount));
    }

    /// @inheritdoc IUnlockCallback
    /// @dev Only reachable from this contract's own unlock calls (the PoolManager only calls back the caller of
    ///      unlock). PAY burns the hook's ERC-6909 claims and takes the asset out to `to`. BUYBACK burns claims and
    ///      swaps them for the coin, which goes to the burn address. The hook's own swap does not run the hook
    ///      callbacks (v4 skips a hook calling itself), so it pays no tax.
    function unlockCallback(bytes calldata data) external onlyPoolManager returns (bytes memory) {
        (Action action, PoolId id, address quote, address to, uint256 amount) =
            abi.decode(data, (Action, PoolId, address, address, uint256));
        Currency q = Currency.wrap(quote);
        if (action == Action.PAY) {
            poolManager.burn(address(this), q.toId(), amount);
            poolManager.take(q, to, amount);
            return "";
        }
        PoolConfig memory c = _pools[id];
        poolManager.burn(address(this), q.toId(), amount);
        BalanceDelta d = poolManager.swap(
            _keyOf(c),
            IPoolManager.SwapParams({
                zeroForOne: c.quoteIs0,
                amountSpecified: -int256(amount),
                sqrtPriceLimitX96: c.quoteIs0 ? TickMath.MIN_SQRT_PRICE + 1 : TickMath.MAX_SQRT_PRICE - 1
            }),
            ""
        );
        (int128 quoteDelta, int128 tokenDelta) = c.quoteIs0 ? (d.amount0(), d.amount1()) : (d.amount1(), d.amount0());
        uint256 used = _abs(quoteDelta);
        if (used < amount) {
            // Not all of it could be swapped: keep the rest as claims and back in the burn reserve.
            poolManager.mint(address(this), q.toId(), amount - used);
            burnReserve[c.token] += amount - used;
        }
        uint256 burned = _abs(tokenDelta);
        if (burned != 0) poolManager.take(Currency.wrap(c.token), to, burned);
        emit BuybackBurned(c.token, used, burned);
        return abi.encode(burned);
    }

    // ------------------------------------------------------------------ unused hook points

    function afterInitialize(address, PoolKey calldata, uint160, int24) external pure returns (bytes4) {
        revert HookNotImplemented();
    }

    function beforeAddLiquidity(address, PoolKey calldata, IPoolManager.ModifyLiquidityParams calldata, bytes calldata)
        external
        pure
        returns (bytes4)
    {
        revert HookNotImplemented();
    }

    function afterAddLiquidity(
        address,
        PoolKey calldata,
        IPoolManager.ModifyLiquidityParams calldata,
        BalanceDelta,
        BalanceDelta,
        bytes calldata
    ) external pure returns (bytes4, BalanceDelta) {
        revert HookNotImplemented();
    }

    function beforeRemoveLiquidity(
        address,
        PoolKey calldata,
        IPoolManager.ModifyLiquidityParams calldata,
        bytes calldata
    ) external pure returns (bytes4) {
        revert HookNotImplemented();
    }

    function afterRemoveLiquidity(
        address,
        PoolKey calldata,
        IPoolManager.ModifyLiquidityParams calldata,
        BalanceDelta,
        BalanceDelta,
        bytes calldata
    ) external pure returns (bytes4, BalanceDelta) {
        revert HookNotImplemented();
    }

    function beforeDonate(address, PoolKey calldata, uint256, uint256, bytes calldata) external pure returns (bytes4) {
        revert HookNotImplemented();
    }

    function afterDonate(address, PoolKey calldata, uint256, uint256, bytes calldata) external pure returns (bytes4) {
        revert HookNotImplemented();
    }
}
