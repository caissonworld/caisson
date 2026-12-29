// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {Ownable, Ownable2Step} from "@openzeppelin/contracts/access/Ownable2Step.sol";

interface ICaissonLauncherBoost {
    function isCaisson(address token) external view returns (bool);
    function treasury() external view returns (address);
}

/// @title CaissonBoost
/// @notice Paid spotlight for CAISSON coins on the CAISSON website. Anyone can boost any CAISSON coin by paying a plan's
///         price in native OKB; the payment goes straight to the CAISSON treasury. There are 3 spotlight slots: a
///         boost takes the slot that frees up first and starts then (immediately if a slot is free), so the
///         schedule is public and nobody can jump the queue. A boost only changes where the coin is shown on the
///         website; it does nothing to the coin, its pool or its price. No refunds.
contract CaissonBoost is Ownable2Step {
    struct Plan {
        uint32 duration; // seconds
        uint128 price; // native OKB (wei); 0 = plan off
    }

    uint8 public constant SLOTS = 3;
    uint8 public constant PLANS = 3;

    ICaissonLauncherBoost public immutable launcher;

    mapping(uint8 planId => Plan) public plans;
    /// @notice When each slot is free again.
    uint64[3] public slotFreeAt;
    uint256 public boostCount;

    event Boosted(
        address indexed token,
        address indexed buyer,
        uint8 indexed slot,
        uint8 planId,
        uint64 start,
        uint64 end,
        uint256 price
    );
    event PlanSet(uint8 indexed planId, uint32 duration, uint128 price);

    error NotCaisson(address token);
    error BadPlan(uint8 planId);
    error BadValue(uint256 sent, uint256 price);
    error PayFailed();

    /// @param plans_ Initial plans (duration in seconds, price in wei), e.g. 1 h / 6 h / 24 h.
    constructor(ICaissonLauncherBoost launcher_, address owner_, Plan[3] memory plans_) Ownable(owner_) {
        launcher = launcher_;
        for (uint8 i; i < PLANS; ++i) {
            _setPlan(i, plans_[i].duration, plans_[i].price);
        }
    }

    /// @notice Boosts `token` with plan `planId`; send exactly the plan's price.
    /// @return slot The spotlight slot used.
    /// @return start When the boost starts (now, or when the slot frees up).
    /// @return end When it ends.
    function boost(address token, uint8 planId) external payable returns (uint8 slot, uint64 start, uint64 end) {
        if (!launcher.isCaisson(token)) revert NotCaisson(token);
        if (planId >= PLANS) revert BadPlan(planId);
        Plan memory plan = plans[planId];
        if (plan.price == 0) revert BadPlan(planId);
        if (msg.value != plan.price) revert BadValue(msg.value, plan.price);

        (slot, start) = nextSlot();
        end = start + plan.duration;
        slotFreeAt[slot] = end;
        unchecked {
            ++boostCount;
        }
        emit Boosted(token, msg.sender, slot, planId, start, end, msg.value);

        (bool ok,) = launcher.treasury().call{value: msg.value}("");
        if (!ok) revert PayFailed();
    }

    /// @notice The slot a boost bought now would use and when it would start.
    function nextSlot() public view returns (uint8 slot, uint64 start) {
        uint64 best = slotFreeAt[0];
        for (uint8 i = 1; i < SLOTS; ++i) {
            if (slotFreeAt[i] < best) {
                best = slotFreeAt[i];
                slot = i;
            }
        }
        start = best > block.timestamp ? best : uint64(block.timestamp);
    }

    /// @notice Changes a plan's duration and price (price 0 switches it off). Affects future boosts only.
    function setPlan(uint8 planId, uint32 duration, uint128 price) external onlyOwner {
        _setPlan(planId, duration, price);
    }

    function _setPlan(uint8 planId, uint32 duration, uint128 price) internal {
        if (planId >= PLANS || (price != 0 && duration == 0)) revert BadPlan(planId);
        plans[planId] = Plan({duration: duration, price: price});
        emit PlanSet(planId, duration, price);
    }
}
