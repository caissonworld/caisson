// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {Script, console2} from "forge-std/Script.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {IPoolManager} from "v4-core/src/interfaces/IPoolManager.sol";
import {PoolSwapTest} from "v4-core/src/test/PoolSwapTest.sol";
import {PoolKey} from "v4-core/src/types/PoolKey.sol";
import {TickMath} from "v4-core/src/libraries/TickMath.sol";
import {CaissonLauncher} from "../src/CaissonLauncher.sol";
import {CaissonHook} from "../src/CaissonHook.sol";
import {CaissonBoost} from "../src/CaissonBoost.sol";

/// @notice LOCAL FORK ONLY: fills a freshly deployed CAISSON stack with example coins and trades so the indexer and
///         the web have something to show. Uses anvil's public test accounts; refuses to run unless
///         CAISSON_FORK_SEED=true. Reads the addresses from deployments/fork.json.
///
///   anvil --fork-url https://rpc.xlayer.tech --port 8546            (keeps chain id 196)
///   forge script script/DeployCaisson.s.sol --rpc-url http://127.0.0.1:8546 --broadcast --private-key <anvil #0>
///   CAISSON_FORK_SEED=true forge script script/SeedFork.s.sol --rpc-url http://127.0.0.1:8546 --broadcast
contract SeedFork is Script {
    // anvil's well-known test keys (public, never hold real value).
    uint256 constant PK0 = 0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80;
    uint256 constant PK1 = 0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d;
    uint256 constant PK2 = 0x5de4111afa1a4b94908f83103eb1f1706367c2e68ca870fc3fb9a804cdab365a;
    uint256 constant PK3 = 0x7c852118294e51e653712a81e05800f419141751be58f605c371e15141b007a6;

    CaissonLauncher launcher;
    CaissonHook hook;
    CaissonBoost boost;
    PoolSwapTest router;
    address usdc;

    function run() external {
        require(vm.envOr("CAISSON_FORK_SEED", false), "set CAISSON_FORK_SEED=true (local fork only)");
        string memory raw = vm.readFile("deployments/fork.json");
        launcher = CaissonLauncher(vm.parseJsonAddress(raw, ".launcher"));
        hook = CaissonHook(vm.parseJsonAddress(raw, ".hook"));
        boost = CaissonBoost(vm.parseJsonAddress(raw, ".boost"));
        IPoolManager pm = IPoolManager(vm.parseJsonAddress(raw, ".poolManager"));
        usdc = vm.parseJsonAddress(raw, ".usdc");

        vm.startBroadcast(PK0);
        router = new PoolSwapTest(pm);
        vm.stopBroadcast();

        // 1) Standard coin in OKB, 3% tax, anti-sniper on, creator first buy 1 OKB.
        address a = _launch(PK1, "Harbor Cat", "HCAT", address(0), 300, false, 0, 0, true, 0, 1 ether);
        // 2) Dividend coin in OKB, 4% tax: 50% holders, 20% burn, 30% creator; high tier.
        address b = _launch(PK2, "Tide Dividend", "TIDE", address(0), 400, true, 5_000, 2_000, false, 1, 0.5 ether);
        // 3) Standard coin in USDC, 2% tax, no trades (the fork has no USDC for test accounts).
        _launch(PK3, "Quay Dollar", "QUAY", usdc, 200, false, 0, 0, false, 0, 0);

        _buy(PK2, a, 0.3 ether);
        _buy(PK3, a, 0.2 ether);
        _buy(PK0, b, 2 ether);
        _buy(PK3, b, 1.5 ether);
        _sell(PK2, a);
        _buy(PK1, b, 0.7 ether);

        vm.startBroadcast(PK1);
        boost.boost{value: 0.1 ether}(a, 0);
        vm.stopBroadcast();
        vm.startBroadcast(PK2);
        boost.boost{value: 1 ether}(b, 2);
        vm.stopBroadcast();

        console2.log("router", address(router));
        console2.log("coin HCAT", a);
        console2.log("coin TIDE", b);
    }

    function _launch(
        uint256 pk,
        string memory name,
        string memory symbol,
        address quote,
        uint16 taxBps,
        bool dividend,
        uint16 holderBps,
        uint16 burnBps,
        bool antiSnipe,
        uint8 tier,
        uint256 firstBuy
    ) internal returns (address token) {
        CaissonLauncher.LaunchParams memory p = CaissonLauncher.LaunchParams({
            name: name,
            symbol: symbol,
            metadataURI: string.concat("caisson://seed/", symbol),
            quote: quote,
            tier: tier,
            taxBps: taxBps,
            dividend: dividend,
            holderBps: holderBps,
            burnBps: burnBps,
            antiSnipe: antiSnipe,
            firstBuy: firstBuy
        });
        vm.startBroadcast(pk);
        (token,) = launcher.launch{value: p.quote == address(0) ? firstBuy : 0}(p);
        vm.stopBroadcast();
    }

    function _buy(uint256 pk, address token, uint256 amount) internal {
        PoolKey memory key = hook.poolKeyOf(token);
        vm.startBroadcast(pk);
        router.swap{value: amount}(
            key,
            IPoolManager.SwapParams({
                zeroForOne: true, amountSpecified: -int256(amount), sqrtPriceLimitX96: TickMath.MIN_SQRT_PRICE + 1
            }),
            PoolSwapTest.TestSettings({takeClaims: false, settleUsingBurn: false}),
            ""
        );
        vm.stopBroadcast();
    }

    function _sell(uint256 pk, address token) internal {
        PoolKey memory key = hook.poolKeyOf(token);
        address who = vm.addr(pk);
        uint256 amount = IERC20(token).balanceOf(who) / 2;
        vm.startBroadcast(pk);
        IERC20(token).approve(address(router), amount);
        router.swap(
            key,
            IPoolManager.SwapParams({
                zeroForOne: false, amountSpecified: -int256(amount), sqrtPriceLimitX96: TickMath.MAX_SQRT_PRICE - 1
            }),
            PoolSwapTest.TestSettings({takeClaims: false, settleUsingBurn: false}),
            ""
        );
        vm.stopBroadcast();
    }
}
