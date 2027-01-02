// Chain constants and the small ABIs the app calls. Pure data + viem: also imported by ../../../../scripts/fork-seed.ts,
// so no "@/" aliases and no browser APIs in this file.
import { parseAbi } from "viem";

export const CHAIN_ID = 196;
export const NATIVE = "0x0000000000000000000000000000000000000000" as const;
export const BURN = "0x000000000000000000000000000000000000dEaD" as const;
export const SUPPLY = 1_000_000_000n * 10n ** 18n;

/** Official Uniswap + helper contracts on X Layer (checked on chain 2026-12-28/29). */
export const XL = {
  poolManager: "0x360E68faCcca8cA495c1B759Fd9EEe466db9FB32",
  universalRouter: "0x1cd182C94fcF42277B80DBB9060F88024809E61E",
  quoter: "0x8928074ca1b241d8ec02815881c1af11e8bc5219",
  permit2: "0x000000000022D473030F116dDEE9F6B43aC78BA3",
  explorer: "https://www.oklink.com/xlayer",
} as const;

export type Hex = `0x${string}`;

/** Addresses of our own contracts (from contracts/deployments/*.json, passed in by the server). */
export type Deployment = {
  network: "fork" | "xlayer";
  launcher: Hex;
  hook: Hex;
  boost: Hex;
  usdc: Hex;
  poolManager: Hex;
  /** CaissonAffiliate. Null until it is deployed: then nothing about affiliates is shown. */
  affiliate: Hex | null;
};

export const launcherAbi = parseAbi([
  "function treasury() view returns (address)",
  "struct LaunchParams { string name; string symbol; string metadataURI; address quote; uint8 tier; uint16 taxBps; bool dividend; uint16 holderBps; uint16 burnBps; bool antiSnipe; uint256 firstBuy; }",
  "struct QuoteConfig { bool enabled; uint128 startMcapLow; uint128 startMcapHigh; uint128 maxFirstBuyLow; uint128 maxFirstBuyHigh; }",
  "function launch(LaunchParams p) payable returns (address token, bytes32 poolId)",
  "function quoteConfig(address quote) view returns (QuoteConfig)",
  "function currentPlatformShare() view returns (uint16)",
  "function launchesPaused() view returns (bool)",
  "function creatorOf(address token) view returns (address)",
  "function setCreator(address token, address next)",
  "function keeper() view returns (address)",
  "event Launched(address indexed token, address indexed creator, bytes32 indexed poolId, address quote, string name, string symbol, string metadataURI, uint256 startMarketCap, uint256 firstBuy)",
  "error Paused()",
  "error BadName()",
  "error BadSymbol()",
  "error BadURI()",
  "error QuoteNotAllowed(address quote)",
  "error BadTier(uint8 tier)",
  "error BadTax(uint16 taxBps)",
  "error BadSplit()",
  "error BadValue()",
  "error FirstBuyTooLarge(uint256 amount, uint256 max)",
]);

export const hookAbi = parseAbi([
  "function claimCreatorFees(address token) returns (uint256)",
  "function claimDividends(address token) returns (uint256)",
  "function buybackAndBurn(address token, uint256 amount, uint256 minOut) returns (uint256)",
  "function creatorFees(address token) view returns (uint256)",
  "function holderReserve(address token) view returns (uint256)",
  "function burnReserve(address token) view returns (uint256)",
  "error SnipeLimit(uint256 bought, uint256 max)",
  "error OnlyCreator()",
  "error NotDividendCoin()",
]);

export const affiliateAbi = parseAbi([
  "function offers(address coin) view returns (address owner, uint16 bps, address quote, uint256 pot, uint256 owed)",
  "function earned(address coin, address affiliate) view returns (uint256)",
  "function broughtBy(address coin, address trader) view returns (address)",
  "function isOpen(address coin) view returns (bool)",
  "function ownerBalance(address coin) view returns (uint256)",
  "function open(address coin, uint16 bps)",
  "function setShare(address coin, uint16 bps)",
  "function withdraw(address coin) returns (uint256)",
  "function close(address coin) returns (uint256)",
  "function claim(address[] coins)",
  "function trade(address coin, address affiliate, address pay, uint256 amount, bytes commands, bytes[] inputs, uint256 deadline) payable",
  "error BadShare(uint16 bps)",
  "error OnlyCreator()",
  "error NotOpen()",
  "error BadValue()",
  "error PayFailed()",
]);

export const erc20Abi = parseAbi([
  "function balanceOf(address) view returns (uint256)",
  "function allowance(address owner, address spender) view returns (uint256)",
  "function approve(address spender, uint256 amount) returns (bool)",
  "function dividendOf(address account) view returns (uint256)",
]);

export const boostAbi = parseAbi([
  "function boost(address token, uint8 planId) payable returns (uint8 slot, uint64 start, uint64 end)",
  "function plans(uint8 planId) view returns (uint32 duration, uint128 price)",
  "function nextSlot() view returns (uint8 slot, uint64 start)",
  "error NotCaisson(address token)",
  "error BadPlan(uint8 planId)",
  "error BadValue(uint256 sent, uint256 price)",
]);

export const permit2Abi = parseAbi([
  "function allowance(address owner, address token, address spender) view returns (uint160 amount, uint48 expiration, uint48 nonce)",
  "function approve(address token, address spender, uint160 amount, uint48 expiration)",
]);

export const routerAbi = parseAbi(["function execute(bytes commands, bytes[] inputs, uint256 deadline) payable"]);

export const quoterAbi = parseAbi([
  "struct PoolKey { address currency0; address currency1; uint24 fee; int24 tickSpacing; address hooks; }",
  "struct QuoteExactSingleParams { PoolKey poolKey; bool zeroForOne; uint128 exactAmount; bytes hookData; }",
  "function quoteExactInputSingle(QuoteExactSingleParams params) returns (uint256 amountOut, uint256 gasEstimate)",
]);
