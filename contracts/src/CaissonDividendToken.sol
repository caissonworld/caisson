// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";
import {SafeCast} from "@openzeppelin/contracts/utils/math/SafeCast.sol";

/// @title CaissonDividendToken
/// @notice ERC-20 of a "dividend coin" launch. Same fixed 1,000,000,000 supply and no owner, mint, pause,
///         blacklist or transfer tax as a standard coin, plus bookkeeping of each holder's share of the trade tax
///         that the coin pays to its holders. The tax itself (in the quote asset) stays inside the CAISSON hook;
///         this contract only records who is owed what, and only the hook can book a distribution or a payout.
/// @dev Classic "magnified dividend per share" accounting. A holder's entitlement is
///      (magnifiedPerShare * balance + correction) / MAGNITUDE - withdrawn; transfers adjust the corrections so
///      that tokens moved later never earn distributions booked before they arrived. Addresses in `isExcluded`
///      (the pool manager, the hook, the launcher, the burn address, optional extras such as a lock contract)
///      hold no shares: they never earn, and their tokens are not counted in `eligibleSupply`.
contract CaissonDividendToken is ERC20 {
    using SafeCast for uint256;

    /// @notice Total supply, minted once in the constructor.
    uint256 public constant TOTAL_SUPPLY = 1_000_000_000e18;
    uint256 internal constant MAGNITUDE = 2 ** 128;
    /// @notice Below this many eligible tokens a distribution is held back and added to the next one, so a
    ///         single dust holder can never receive a whole distribution (and the per-share figure stays small).
    uint256 public constant MIN_ELIGIBLE = 1_000e18;

    /// @notice The launcher that received the whole supply.
    address public immutable launcher;
    /// @notice The CAISSON hook: the only address that books distributions and payouts.
    address public immutable hook;

    /// @notice Launch metadata (image, description) chosen by the creator; never changes.
    string public metadataURI;

    /// @notice Addresses that hold no dividend shares. Fixed at construction.
    mapping(address account => bool) public isExcluded;
    /// @notice Tokens held by non-excluded addresses (the share base of a distribution).
    uint256 public eligibleSupply;
    /// @notice Quote units booked for holders but not yet spread (no eligible holders at the time).
    uint256 public undistributed;
    /// @notice All quote units spread to holders so far.
    uint256 public totalDistributed;

    uint256 internal _magnifiedPerShare;
    mapping(address account => int256) internal _corrections;
    /// @notice Quote units already paid out to each holder.
    mapping(address account => uint256) public withdrawn;

    event DividendsDistributed(uint256 amount, uint256 eligibleSupply);
    event DividendWithdrawn(address indexed account, uint256 amount);

    error NotHook();

    constructor(
        string memory name_,
        string memory symbol_,
        string memory metadataURI_,
        address launcher_,
        address hook_,
        address[] memory excluded
    ) ERC20(name_, symbol_) {
        launcher = launcher_;
        hook = hook_;
        metadataURI = metadataURI_;
        isExcluded[launcher_] = true;
        isExcluded[hook_] = true;
        for (uint256 i; i < excluded.length; ++i) {
            isExcluded[excluded[i]] = true;
        }
        _mint(launcher_, TOTAL_SUPPLY);
    }

    modifier onlyHook() {
        if (msg.sender != hook) revert NotHook();
        _;
    }

    /// @notice Spreads `amount` quote units (plus anything held back earlier) over the eligible holders.
    ///         Only the hook, right after it collected the holders' part of a trade tax.
    function distribute(uint256 amount) external onlyHook {
        uint256 total = amount + undistributed;
        if (total == 0) return;
        uint256 base = eligibleSupply;
        if (base < MIN_ELIGIBLE) {
            undistributed = total;
            return;
        }
        undistributed = 0;
        _magnifiedPerShare += total * MAGNITUDE / base;
        totalDistributed += total;
        emit DividendsDistributed(total, base);
    }

    /// @notice Marks `account`'s whole unpaid dividend as withdrawn and returns it; the hook then pays it out.
    function withdrawFor(address account) external onlyHook returns (uint256 amount) {
        amount = dividendOf(account);
        if (amount == 0) return 0;
        withdrawn[account] += amount;
        emit DividendWithdrawn(account, amount);
    }

    /// @notice Quote units `account` has earned in total (paid or not).
    function accumulativeDividendOf(address account) public view returns (uint256) {
        if (isExcluded[account]) return 0;
        int256 magnified = (_magnifiedPerShare * balanceOf(account)).toInt256() + _corrections[account];
        return magnified <= 0 ? 0 : uint256(magnified) / MAGNITUDE;
    }

    /// @notice Quote units `account` can claim now.
    function dividendOf(address account) public view returns (uint256) {
        uint256 total = accumulativeDividendOf(account);
        uint256 paid = withdrawn[account];
        return total > paid ? total - paid : 0;
    }

    /// @dev Keeps every holder's entitlement unchanged by the move and tracks the eligible supply.
    function _update(address from, address to, uint256 value) internal override {
        super._update(from, to, value);
        bool fromIn = from != address(0) && !isExcluded[from];
        bool toIn = to != address(0) && !isExcluded[to];
        if (!fromIn && !toIn) return;
        int256 magnified = (_magnifiedPerShare * value).toInt256();
        if (fromIn) _corrections[from] += magnified;
        if (toIn) _corrections[to] -= magnified;
        if (fromIn && !toIn) eligibleSupply -= value;
        else if (toIn && !fromIn) eligibleSupply += value;
    }
}
