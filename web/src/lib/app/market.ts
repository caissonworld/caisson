// Trading any X Layer token through the official Uniswap Universal Router: v2, v3 and v4 pools, up to two hops, paid
// and received in OKB or USDC. Pure viem, no browser APIs (scripts/market-test.ts runs this same code on the fork).
//
// The CAISSON fee (0.5%) is always taken in OKB or USDC, never in the token: before the swap on a buy, after it on a
// sell. It is part of the same transaction the user signs, so there is no contract of ours in between.
import { encodeAbiParameters, encodeFunctionData, encodePacked, keccak256, parseAbi, parseAbiParameters, toHex, type Hex, type PublicClient } from "viem";
import { NATIVE, XL, quoterAbi, routerAbi } from "./chain";
import { memeQuote, STOCK_POOL_FEE, stockQuote } from "./quotes";
import type { PermitSingle, PoolKey } from "./swap";
import probe from "./trade-probe.json";

export const FEE_BPS = 50;

export const MX = {
  wokb: "0xe538905cf8410324e03A5A23C1c177a474D59b2b",
  usdc: "0xB6CEceAB302E2E4948951eE7843FC24E92933061",
  usdt0: "0x779ded0c9e1022225f8e0630b35a9b54be713736",
  usdg: "0x4ae46a509f6b1d9056937ba4500cb143933d2dc8",
  quoterV3: "0xd1b797d92d87b688193a2b976efc8d577d204343",
  v2Factory: "0xDf38F24fE153761634Be942F9d859f3DBA857E95",
  v3Factory: "0x4B2ab38DBF28D31D467aA8993f6c2585981D6804",
  positionManager: "0xcF1EAFC6928dC385A342E7C6491d371d2871458b",
} as const;

const low = (a: string) => a.toLowerCase();
const same = (a: string, b: string) => low(a) === low(b);
const WOKB = MX.wokb as Hex;
/** OKB and WOKB are the same money: the router wraps and unwraps on the way. */
const money = (a: string) => (same(a, NATIVE) ? low(WOKB) : low(a));

/** One Uniswap pool, as the server resolved it from the chain. */
export type MarketPool = {
  v: 2 | 3 | 4;
  address: string; // pair, pool, or v4 pool id
  t0: Hex;
  t1: Hex;
  fee: number;
  tickSpacing: number;
  hooks: Hex;
  reserveUsd: number;
};

/** The deep pools between the four currencies other tokens are quoted in (checked on chain 2026-12-29). */
const v3 = (address: string, a: string, b: string, fee: number): MarketPool => {
  const [t0, t1] = low(a) < low(b) ? [a, b] : [b, a];
  return { v: 3, address, t0: t0 as Hex, t1: t1 as Hex, fee, tickSpacing: 0, hooks: NATIVE, reserveUsd: 0 };
};
const BASE: MarketPool[] = [
  v3("0x9f73888fb725a3409548bc8d2e42365ac063e148", MX.usdc, MX.wokb, 500),
  v3("0xe3be6a0137f1b0602fc1a4841686f43b340a5082", MX.usdt0, MX.wokb, 500),
  v3("0x5d7e3ad08b0c52e460787677b0632cd024df437c", MX.usdg, MX.wokb, 500),
  v3("0xeeeb3c1f61dc3070c675c2670a3f2188a060012d", MX.usdc, MX.usdt0, 100),
  v3("0xbb9a35f790ea6ea9763b99e885f33bcf95860d40", MX.usdc, MX.usdg, 100),
];
export const QUOTES = new Set([NATIVE, MX.wokb, MX.usdc, MX.usdt0, MX.usdg].map(low));

export type Hop = { pool: MarketPool; from: Hex; to: Hex };

const other = (p: MarketPool, token: string): Hex | null => (same(p.t0, token) ? p.t1 : same(p.t1, token) ? p.t0 : null);

/** Buy routes from `pay` (OKB = NATIVE, or USDC) to `token`: straight, or through one deep pool first. */
export function routesFor(pay: Hex, token: Hex, pools: MarketPool[]): Hop[][] {
  const out: Hop[][] = [];
  for (const p of pools) {
    const q = other(p, token);
    if (!q || !QUOTES.has(low(q))) continue;
    if (money(q) === money(pay)) out.push([{ pool: p, from: q, to: token }]);
    else {
      const b = BASE.find((x) => (money(x.t0) === money(pay) && money(x.t1) === money(q)) || (money(x.t1) === money(pay) && money(x.t0) === money(q)));
      if (!b || same(b.address, p.address)) continue;
      const from = money(b.t0) === money(pay) ? b.t0 : b.t1;
      out.push([{ pool: b, from, to: other(b, from)! }, { pool: p, from: q, to: token }]);
    }
  }
  return out;
}
/**
 * OKB into a CAISSON coin that is paired with a stock token or a meme coin, in one transaction. Stock: OKB -> the
 * stock's stablecoin (deep pool) -> the stock token (its own pool) -> the coin (its locked v4 pool with our hook).
 * Meme coin: OKB -> the meme coin (its deepest pool) -> the coin. Null when there is no such route (OKB and USDC pairs).
 */
export function pairCoinRoute(coin: Hex, quote: string, hook: Hex): Hop[] | null {
  const meme = memeQuote(quote), stock = stockQuote(quote);
  if (meme) {
    const token = meme.address as Hex;
    return [{ pool: meme.pool, from: other(meme.pool, token)!, to: token }, { pool: coinPool(coin, token, hook), from: token, to: coin }];
  }
  if (!stock) return null;
  const base = BASE.find((b) => (same(b.t0, WOKB) && same(b.t1, stock.stable)) || (same(b.t1, WOKB) && same(b.t0, stock.stable)));
  if (!base) return null;
  const stable = other(base, WOKB)!;
  const stockToken = stock.address as Hex;
  return [
    { pool: base, from: WOKB, to: stable },
    { pool: v3(stock.pool, stable, stockToken, STOCK_POOL_FEE), from: stable, to: stockToken },
    { pool: coinPool(coin, stockToken, hook), from: stockToken, to: coin },
  ];
}
/** OKB into any CAISSON coin, whatever it is paired with: the second half of paying from another network. */
export function okbRoute(coin: Hex, quote: string, hook: Hex): Hop[] {
  const pair = pairCoinRoute(coin, quote, hook);
  if (pair) return pair;
  if (same(quote, NATIVE)) return [{ pool: coinPool(coin, NATIVE, hook), from: NATIVE, to: coin }];
  return [{ pool: BASE[0]!, from: WOKB, to: MX.usdc }, { pool: coinPool(coin, MX.usdc, hook), from: MX.usdc, to: coin }];
}
/** A CAISSON coin traded in the asset it is priced in: one hop through its own pool. */
export const ownRoute = (coin: Hex, quote: Hex, hook: Hex): Hop[] => [{ pool: coinPool(coin, quote, hook), from: quote, to: coin }];
/** A CAISSON coin's own locked pool. */
function coinPool(coin: Hex, quote: Hex, hook: Hex): MarketPool {
  const [t0, t1] = low(coin) < low(quote) ? [coin, quote] : [quote, coin];
  return { v: 4, address: "", t0, t1, fee: 0, tickSpacing: 200, hooks: hook, reserveUsd: 0 };
}
/** The same route walked backwards, for a sell. */
export const reversed = (r: Hop[]): Hop[] => [...r].reverse().map((h) => ({ pool: h.pool, from: h.to, to: h.from }));

// ------------------------------------------------------------------ quotes

const quoterV3Abi = parseAbi([
  "struct QuoteExactInputSingleParams { address tokenIn; address tokenOut; uint256 amountIn; uint24 fee; uint160 sqrtPriceLimitX96; }",
  "function quoteExactInputSingle(QuoteExactInputSingleParams params) returns (uint256 amountOut, uint160 sqrtPriceX96After, uint32 initializedTicksCrossed, uint256 gasEstimate)",
]);
const pairAbi = parseAbi(["function getReserves() view returns (uint112 reserve0, uint112 reserve1, uint32 blockTimestampLast)"]);

const keyOf = (p: MarketPool): PoolKey => ({ currency0: p.t0, currency1: p.t1, fee: p.fee, tickSpacing: p.tickSpacing, hooks: p.hooks });

async function quoteHop(pub: PublicClient, h: Hop, amount: bigint): Promise<bigint> {
  const zfo = same(h.pool.t0, h.from);
  if (h.pool.v === 2) {
    const [r0, r1] = await pub.readContract({ abi: pairAbi, address: h.pool.address as Hex, functionName: "getReserves" });
    const [rin, rout] = zfo ? [r0, r1] : [r1, r0];
    const x = amount * 997n;
    return (x * rout) / (rin * 1000n + x);
  }
  if (h.pool.v === 3) {
    const { result } = await pub.simulateContract({
      abi: quoterV3Abi,
      address: MX.quoterV3 as Hex,
      functionName: "quoteExactInputSingle",
      args: [{ tokenIn: h.from, tokenOut: h.to, amountIn: amount, fee: h.pool.fee, sqrtPriceLimitX96: 0n }],
    });
    return result[0];
  }
  const { result } = await pub.simulateContract({
    abi: quoterAbi,
    address: XL.quoter as Hex,
    functionName: "quoteExactInputSingle",
    args: [{ poolKey: keyOf(h.pool), zeroForOne: zfo, exactAmount: amount, hookData: "0x" }],
  });
  return result[0];
}

const lessBps = (x: bigint, bps: number) => (x * BigInt(Math.round((10_000 - bps) * 100))) / 1_000_000n;

/** What a route pays out, CAISSON fee and the token's own transfer tax included. */
export async function quoteRoute(pub: PublicClient, route: Hop[], amountIn: bigint, side: "buy" | "sell", tax: Tax, feeBps: number = FEE_BPS): Promise<bigint> {
  let x = side === "buy" ? lessBps(amountIn, feeBps) : lessBps(amountIn, tax.sellBps);
  for (const h of route) x = await quoteHop(pub, h, x);
  return side === "buy" ? lessBps(x, tax.buyBps) : lessBps(x, feeBps);
}

/** The best of the candidate routes for this amount. Pools that cannot fill it are skipped. */
export async function bestRoute(pub: PublicClient, routes: Hop[][], amountIn: bigint, side: "buy" | "sell", tax: Tax): Promise<{ route: Hop[]; out: bigint } | null> {
  const all = await Promise.all(routes.map((route) => quoteRoute(pub, route, amountIn, side, tax).then((out) => ({ route, out }), () => null)));
  return all.reduce<{ route: Hop[]; out: bigint } | null>((a, b) => (b && b.out > 0n && (!a || b.out > a.out) ? b : a), null);
}

/** How much worse than the pool's current price this size trades, in percent. */
export async function priceImpact(pub: PublicClient, route: Hop[], amountIn: bigint, out: bigint, side: "buy" | "sell", tax: Tax): Promise<number | null> {
  const tiny = amountIn / 2000n;
  if (tiny < 1000n) return null;
  try {
    const t = await quoteRoute(pub, route, tiny, side, tax);
    if (t < 1000n) return null;
    return Math.max(0, (1 - (Number(out) / Number(amountIn)) / (Number(t) / Number(tiny))) * 100);
  } catch {
    return null;
  }
}

// ------------------------------------------------------------------ router commands

const C = { v3: "00", permit2Pull: "02", sweep: "04", transfer: "05", payPortion: "06", v2: "08", permit: "0a", wrap: "0b", unwrap: "0c", v4: "10" } as const;
const TO_USER = "0x0000000000000000000000000000000000000001" as Hex;
const TO_ROUTER = "0x0000000000000000000000000000000000000002" as Hex;
const ALL = 1n << 255n; // "everything the router holds"
const pv3 = parseAbiParameters("address recipient, uint256 amountIn, uint256 minOut, bytes path, bool payerIsUser, uint256[] minHopPriceX36");
const pv2 = parseAbiParameters("address recipient, uint256 amountIn, uint256 minOut, address[] path, bool payerIsUser, uint256[] minHopPriceX36");
const pTo = parseAbiParameters("address token, address recipient, uint256 amount");
const pPull = parseAbiParameters("address token, address recipient, uint160 amount");
const pWrap = parseAbiParameters("address recipient, uint256 amount");
const pv4 = parseAbiParameters("bytes actions, bytes[] params");
const pSettle = parseAbiParameters("address currency, uint256 amount, bool payerIsUser");
const pTake = parseAbiParameters("address currency, address recipient, uint256 amount");
const pSwap = parseAbiParameters(
  "((address currency0, address currency1, uint24 fee, int24 tickSpacing, address hooks) poolKey, bool zeroForOne, uint128 amountIn, uint128 amountOutMinimum, uint256 minHopPriceX36, bytes hookData)",
);
const pPermit = parseAbiParameters("((address token, uint160 amount, uint48 expiration, uint48 nonce) details, address spender, uint256 sigDeadline) permit, bytes signature");

export type TradeArgs = {
  side: "buy" | "sell";
  /** Hops in the direction of the trade (a sell takes `reversed(buyRoute)`). */
  route: Hop[];
  /** OKB (NATIVE) or USDC: what a buy pays and a sell receives. */
  money: Hex;
  amountIn: bigint;
  minOut: bigint;
  feeTo: Hex;
  /** The CAISSON fee in basis points; 0.5% unless given. A CAISSON coin passes 0: it pays its own trade tax instead. */
  feeBps?: number;
  permit?: { permit: PermitSingle; signature: Hex };
  /**
   * Set when the affiliate contract calls the router for the trader: it has put the input into the router already,
   * and everything that comes out must name the trader, because "whoever calls" would be that contract.
   */
  heldFor?: Hex;
};

export function tradeCommands(a: TradeArgs): { commands: Hex; inputs: Hex[]; value: bigint } {
  let commands = "0x";
  const inputs: Hex[] = [];
  const push = (c: string, input: Hex) => { commands += c; inputs.push(input); };
  if (a.permit) push(C.permit, encodeAbiParameters(pPermit, [a.permit.permit, a.permit.signature]));

  const isBuy = a.side === "buy";
  const feeBps = a.feeBps ?? FEE_BPS;
  let cur = (isBuy ? a.money : a.route[0]!.from) as Hex;
  let amount = a.amountIn;
  const user = a.heldFor ?? TO_USER;
  let fromUser = !same(cur, NATIVE) && !a.heldFor; // ERC-20 inputs are pulled from the wallet by the first hop, OKB is already in the router
  if (isBuy) {
    const fee = (a.amountIn * BigInt(feeBps)) / 10_000n;
    if (fee > 0n) {
      if (fromUser) push(C.permit2Pull, encodeAbiParameters(pPull, [cur, a.feeTo, fee]));
      else push(C.transfer, encodeAbiParameters(pTo, [NATIVE, a.feeTo, fee]));
      amount -= fee;
    }
  }
  a.route.forEach((h, i) => {
    if (same(cur, NATIVE) && same(h.from, WOKB)) push(C.wrap, encodeAbiParameters(pWrap, [TO_ROUTER, i === 0 ? amount : ALL]));
    else if (same(cur, WOKB) && same(h.from, NATIVE)) push(C.unwrap, encodeAbiParameters(pWrap, [TO_ROUTER, 0n]));
    const amt = i === 0 ? amount : ALL;
    const last = i === a.route.length - 1;
    const direct = last && isBuy; // the token goes straight to the buyer (one transfer, so a taxed token is taxed once)
    const to = direct ? user : TO_ROUTER;
    const min = direct ? a.minOut : 0n;
    if (h.pool.v === 2) push(C.v2, encodeAbiParameters(pv2, [to, amt, min, [h.from, h.to], fromUser, []]));
    else if (h.pool.v === 3) push(C.v3, encodeAbiParameters(pv3, [to, amt, min, encodePacked(["address", "uint24", "address"], [h.from, h.pool.fee, h.to]), fromUser, []]));
    else {
      push(C.v4, encodeAbiParameters(pv4, [
        "0x0b060e", // SETTLE, SWAP_EXACT_IN_SINGLE (amount 0 = all that was settled), TAKE (amount 0 = all of it)
        [
          encodeAbiParameters(pSettle, [h.from, amt, fromUser]),
          encodeAbiParameters(pSwap, [{ poolKey: keyOf(h.pool), zeroForOne: same(h.pool.t0, h.from), amountIn: 0n, amountOutMinimum: min, minHopPriceX36: 0n, hookData: "0x" }]),
          encodeAbiParameters(pTake, [h.to, to, 0n]),
        ],
      ]));
    }
    cur = h.to;
    fromUser = false;
  });
  if (!isBuy) {
    if (same(cur, WOKB) && same(a.money, NATIVE)) push(C.unwrap, encodeAbiParameters(pWrap, [TO_ROUTER, 0n]));
    if (feeBps > 0) push(C.payPortion, encodeAbiParameters(pTo, [a.money, a.feeTo, BigInt(feeBps)]));
    push(C.sweep, encodeAbiParameters(pTo, [a.money, user, a.minOut]));
  }
  return { commands: commands as Hex, inputs, value: isBuy && same(a.money, NATIVE) ? a.amountIn : 0n };
}

export function buildTrade(a: TradeArgs & { deadline: bigint }): { to: Hex; data: Hex; value: bigint } {
  const c = tradeCommands(a);
  return { to: XL.universalRouter as Hex, data: encodeFunctionData({ abi: routerAbi, functionName: "execute", args: [c.commands, c.inputs, a.deadline] }), value: c.value };
}

// ------------------------------------------------------------------ test buy + test sell (simulation only)

export type Tax = { buyBps: number; sellBps: number };
export const NO_TAX: Tax = { buyBps: 0, sellBps: 0 };
/** `costPct`: what is lost by buying and selling straight back (pool fees, taxes, our fee, price movement). */
export type Probe = Tax & { canBuy: boolean; canSell: boolean; costPct: number | null };

const SENTINEL = BigInt(keccak256(toHex("caisson.probe.amount"))) >> 130n;
const probeParams = parseAbiParameters("address router, address permit2, address token, bytes buyCommands, bytes[] buyInputs, bytes sellCommands, bytes[] sellInputs");

/** Simulates buying with a little OKB and selling it all again, in one eth_call. Nothing is sent. */
export async function probeToken(pub: PublicClient, route: Hop[], token: Hex, amount = 10n ** 16n): Promise<Probe> {
  const feeTo = "0x000000000000000000000000000000000000dEaD" as Hex;
  const buy = tradeCommands({ side: "buy", route, money: NATIVE, amountIn: amount, minOut: 0n, feeTo });
  const back = reversed(route);
  const sell = tradeCommands({ side: "sell", route: back, money: NATIVE, amountIn: SENTINEL, minOut: 0n, feeTo });
  const args = encodeAbiParameters(probeParams, [XL.universalRouter as Hex, XL.permit2 as Hex, token, buy.commands, buy.inputs, sell.commands, sell.inputs]);
  const res = await pub.call({ account: WOKB, data: (probe.bytecode + args.slice(2)) as Hex, value: amount, gas: 12_000_000n });
  if (!res.data || res.data.length < 2 + 64 * 4) return { canBuy: false, canSell: false, buyBps: 0, sellBps: 0, costPct: null };
  const word = (i: number) => BigInt(`0x${res.data!.slice(2 + 64 * i, 2 + 64 * (i + 1))}`);
  const [ok, got, sold, paid] = [word(0) === 1n, word(1), word(2) === 1n, word(3)];
  if (!ok || got === 0n) return { canBuy: false, canSell: false, buyBps: 0, sellBps: 0, costPct: null };
  const expect = await quoteRoute(pub, route, amount, "buy", NO_TAX).catch(() => got);
  const buyBps = taxOf(got, expect);
  let sellBps = 0;
  if (sold) {
    // the test buy moved the price a little: compare with a sell quoted on the untouched pool, corrected for that move
    const e = await quoteRoute(pub, back, got, "sell", NO_TAX).catch(() => 0n);
    if (e > 0n) sellBps = taxOf(paid, e);
  }
  const costPct = sold && paid > 0n ? Math.max(0, (1 - Number(paid) / Number(amount)) * 100) : null;
  return { canBuy: true, canSell: sold && paid > 0n, buyBps, sellBps, costPct };
}
/** Difference between what came out and what the pool alone would give. Under 0.6% is rounding and price movement. */
const taxOf = (real: bigint, ideal: bigint) => {
  if (ideal <= 0n || real >= ideal) return 0;
  const bps = Number(((ideal - real) * 10_000n) / ideal);
  return bps < 60 ? 0 : bps;
};
