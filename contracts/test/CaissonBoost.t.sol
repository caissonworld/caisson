// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {CaissonBase} from "./utils/CaissonBase.sol";
import {CaissonBoost, ICaissonLauncherBoost} from "../src/CaissonBoost.sol";

contract CaissonBoostTest is CaissonBase {
    CaissonBoost boostC;
    address token;

    function setUp() public override {
        super.setUp();
        CaissonBoost.Plan[3] memory plans = [
            CaissonBoost.Plan({duration: 1 hours, price: uint128(0.1e18)}),
            CaissonBoost.Plan({duration: 6 hours, price: uint128(0.4e18)}),
            CaissonBoost.Plan({duration: 24 hours, price: uint128(1e18)})
        ];
        boostC = new CaissonBoost(ICaissonLauncherBoost(address(launcher)), admin, plans);
        token = _launchSimple(NATIVE);
        vm.deal(alice, 100 * OKB);
    }

    function test_BoostPaysTreasuryAndFillsSlots() public {
        uint256 t0 = treasury.balance;
        vm.startPrank(alice);
        (uint8 s0, uint64 start0, uint64 end0) = boostC.boost{value: 0.1e18}(token, 0);
        (uint8 s1,,) = boostC.boost{value: 0.4e18}(token, 1);
        (uint8 s2,,) = boostC.boost{value: 1e18}(token, 2);
        vm.stopPrank();
        assertEq(treasury.balance - t0, 1.5e18);
        assertEq(start0, block.timestamp);
        assertEq(end0, block.timestamp + 1 hours);
        assertTrue(s0 != s1 && s1 != s2 && s0 != s2);

        // All 3 slots busy: the next boost queues on the slot that frees first (the 1 h one).
        (uint8 next, uint64 when) = boostC.nextSlot();
        assertEq(next, s0);
        assertEq(when, end0);
        vm.prank(alice);
        (, uint64 start3, uint64 end3) = boostC.boost{value: 0.1e18}(token, 0);
        assertEq(start3, end0);
        assertEq(end3, end0 + 1 hours);
    }

    function test_RevertWhen_BadBoost() public {
        vm.startPrank(alice);
        vm.expectRevert(abi.encodeWithSelector(CaissonBoost.NotCaisson.selector, address(usdc)));
        boostC.boost{value: 0.1e18}(address(usdc), 0);
        vm.expectRevert(abi.encodeWithSelector(CaissonBoost.BadValue.selector, 0.2e18, 0.1e18));
        boostC.boost{value: 0.2e18}(token, 0);
        vm.expectRevert(abi.encodeWithSelector(CaissonBoost.BadPlan.selector, uint8(3)));
        boostC.boost{value: 0.1e18}(token, 3);
        vm.stopPrank();
    }

    function test_AdminChangesPlan() public {
        vm.prank(admin);
        boostC.setPlan(0, 1 hours, 0.05e18);
        vm.prank(alice);
        boostC.boost{value: 0.05e18}(token, 0);
        vm.prank(admin);
        boostC.setPlan(2, 0, 0); // switched off
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(CaissonBoost.BadPlan.selector, uint8(2)));
        boostC.boost{value: 1e18}(token, 2);
        vm.prank(alice);
        vm.expectRevert();
        boostC.setPlan(0, 1, 1);
    }
}
