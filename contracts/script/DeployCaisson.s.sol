// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {Script, console2} from "forge-std/Script.sol";
import {IERC20Metadata} from "@openzeppelin/contracts/token/ERC20/extensions/IERC20Metadata.sol";
import {IPoolManager} from "v4-core/src/interfaces/IPoolManager.sol";
import {Hooks} from "v4-core/src/libraries/Hooks.sol";
import {CaissonLauncher} from "../src/CaissonLauncher.sol";
import {CaissonHook} from "../src/CaissonHook.sol";
import {CaissonBoost, ICaissonLauncherBoost} from "../src/CaissonBoost.sol";

/// @notice Deploys the CAISSON stack on X Layer: launcher (+ its token deployer), hook (CREATE2, salt mined so the
///         address carries the hook flags) and Boost; then sets the quote assets, the keeper and the owner.
///
///   Env (all optional except where noted):
///     CAISSON_OWNER         final owner (admin)          required on mainnet (chain 196)
///     CAISSON_TREASURY      receiver of platform share   required on mainnet
///     CAISSON_KEEPER        buyback-and-burn runner      default: none (set later)
///     CAISSON_POOL_MANAGER  Uniswap v4 PoolManager       default 0x360E68faCcca8cA495c1B759Fd9EEe466db9FB32
///     CAISSON_USDC          native Circle USDC           default 0xB6CEceAB302E2E4948951eE7843FC24E92933061
///     CAISSON_OUT           JSON path                    default deployments/<chainid>.json
///
///   Settings (owner decisions 2026-12-28): native OKB tiers 35 / 59 OKB (about $3K / $5K) with first-buy caps
///   1 / 1.8 OKB; USDC tiers 3,000 / 5,000 with caps 85 / 153; platform share 0%; Boost 1 h 0.1 OKB, 6 h 0.4 OKB,
///   24 h 1 OKB. The broadcaster owns the contracts while they are wired, then hands ownership to CAISSON_OWNER
///   (two-step: the owner accepts with one transaction) unless the broadcaster already is that owner.
contract DeployCaisson is Script {
    uint160 constant HOOK_FLAGS = Hooks.BEFORE_INITIALIZE_FLAG | Hooks.BEFORE_SWAP_FLAG | Hooks.AFTER_SWAP_FLAG
        | Hooks.BEFORE_SWAP_RETURNS_DELTA_FLAG | Hooks.AFTER_SWAP_RETURNS_DELTA_FLAG;

    function run() external {
        bool mainnet = block.chainid == 196;
        IPoolManager pm =
            IPoolManager(vm.envOr("CAISSON_POOL_MANAGER", address(0x360E68faCcca8cA495c1B759Fd9EEe466db9FB32)));
        address usdc = vm.envOr("CAISSON_USDC", address(0xB6CEceAB302E2E4948951eE7843FC24E92933061));
        address owner = mainnet ? vm.envAddress("CAISSON_OWNER") : vm.envOr("CAISSON_OWNER", msg.sender);
        address treasury = mainnet ? vm.envAddress("CAISSON_TREASURY") : vm.envOr("CAISSON_TREASURY", msg.sender);
        address keeper = vm.envOr("CAISSON_KEEPER", address(0));
        require(owner != address(0) && treasury != address(0), "owner/treasury missing");
        require(address(pm).code.length != 0, "pool manager has no code");
        require(CREATE2_FACTORY.code.length != 0, "deterministic deployer missing");
        require(usdc.code.length != 0 && IERC20Metadata(usdc).decimals() == 6, "USDC missing or not 6 decimals");

        vm.startBroadcast();
        address deployer = msg.sender;
        uint256 startBlock = block.number;

        CaissonLauncher launcher = new CaissonLauncher(pm, deployer, treasury);
        bytes memory args = abi.encode(pm, address(launcher));
        (bytes32 salt, address expected) = _mineSalt(keccak256(abi.encodePacked(type(CaissonHook).creationCode, args)));
        CaissonHook hook = new CaissonHook{salt: salt}(pm, address(launcher));
        require(address(hook) == expected, "hook address mismatch");
        launcher.initialize(hook);

        launcher.setQuote(address(0), true, 35e18, 59e18, 1e18, 1.8e18);
        launcher.setQuote(usdc, true, 3_000e6, 5_000e6, 85e6, 153e6);
        if (keeper != address(0)) launcher.setKeeper(keeper);

        CaissonBoost.Plan[3] memory plans = [
            CaissonBoost.Plan({duration: 1 hours, price: uint128(0.1e18)}),
            CaissonBoost.Plan({duration: 6 hours, price: uint128(0.4e18)}),
            CaissonBoost.Plan({duration: 24 hours, price: uint128(1e18)})
        ];
        CaissonBoost boost = new CaissonBoost(ICaissonLauncherBoost(address(launcher)), deployer, plans);

        if (owner != deployer) {
            launcher.transferOwnership(owner);
            boost.transferOwnership(owner);
        }
        vm.stopBroadcast();

        console2.log("CaissonLauncher     ", address(launcher));
        console2.log("CaissonTokenDeployer", address(launcher.tokenDeployer()));
        console2.log("CaissonHook         ", address(hook));
        console2.log("CaissonBoost        ", address(boost));
        console2.log("owner (pending if different from deployer)", owner);

        string memory k = "caisson";
        vm.serializeUint(k, "chainId", block.chainid);
        vm.serializeUint(k, "startBlock", startBlock);
        vm.serializeAddress(k, "poolManager", address(pm));
        vm.serializeAddress(k, "usdc", usdc);
        vm.serializeAddress(k, "launcher", address(launcher));
        vm.serializeAddress(k, "tokenDeployer", address(launcher.tokenDeployer()));
        vm.serializeAddress(k, "hook", address(hook));
        vm.serializeAddress(k, "boost", address(boost));
        vm.serializeAddress(k, "owner", owner);
        vm.serializeAddress(k, "treasury", treasury);
        string memory json = vm.serializeAddress(k, "keeper", keeper);
        string memory out = vm.envOr("CAISSON_OUT", string.concat("deployments/", vm.toString(block.chainid), ".json"));
        vm.writeJson(json, out);
    }

    /// @dev First salt whose CREATE2 address carries exactly the hook flags in its low 14 bits.
    function _mineSalt(bytes32 initHash) internal pure returns (bytes32 salt, address addr) {
        for (uint256 i; i < 400_000; ++i) {
            salt = bytes32(i);
            addr = vm.computeCreate2Address(salt, initHash, CREATE2_FACTORY);
            if (uint160(addr) & Hooks.ALL_HOOK_MASK == HOOK_FLAGS) return (salt, addr);
        }
        revert("no salt found");
    }
}
