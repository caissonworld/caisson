// The affiliate feature: a creator shares 10 to 50% of their own trade tax with whoever brings traders to the coin.
// Link: /app/coin/<coin>?ref=<wallet>. The first buy through a link ties the buyer to it on chain, per coin; before
// that it only lives in this browser. Trades that earn somebody a part go through contracts/src/CaissonAffiliate.sol,
// which calls the same Uniswap router with the same route; every other trade goes to the router directly.
// Pure viem (scripts/affiliate-test.ts runs this same code on the fork).
import { encodeFunctionData, type Hex } from "viem";
import { affiliateAbi, NATIVE } from "./chain";
import { tradeCommands, type TradeArgs } from "./market";
import type { Coin } from "./types";

export const SHARES = [1000, 2000, 3000, 4000, 5000] as const;
const ADDR = /^0x[0-9a-fA-F]{40}$/;
const low = (a: string) => a.toLowerCase();

/** The creator's part of the tax, as a share of the traded amount (0.03 = 3%). */
export const creatorPart = (c: Pick<Coin, "taxBps" | "platformBps" | "holderBps" | "burnBps">) =>
  (c.taxBps / 10_000) * (1 - c.platformBps / 10_000) * (1 - (c.holderBps + c.burnBps) / 10_000);
/** What an affiliate earns from a trade of this size, in the same unit as `traded`. */
export const affiliateCut = (c: Parameters<typeof creatorPart>[0], bps: number, traded: number) => traded * creatorPart(c) * (bps / 10_000);

export const refLink = (origin: string, coin: string, wallet: string) => `${origin}/app/coin/${coin}?ref=${wallet}`;

// ---- the link a visitor came through, per coin, for 30 days
const KEEP = 30 * 86_400_000;
const key = (coin: string) => `caisson.ref.${low(coin)}`;
/** Call once per coin page: remembers ?ref= (the latest link wins until the first buy settles it on chain). */
export function keepRef(coin: string, search: string): string | null {
  const ref = new URLSearchParams(search).get("ref");
  try {
    if (ref && ADDR.test(ref)) localStorage.setItem(key(coin), JSON.stringify({ a: low(ref), at: Date.now() }));
    const x = JSON.parse(localStorage.getItem(key(coin)) ?? "null") as { a: string; at: number } | null;
    return x && ADDR.test(x.a) && Date.now() - x.at < KEEP ? x.a : null;
  } catch {
    return ref && ADDR.test(ref) ? low(ref) : null; // private window: counts while the page stays open
  }
}

/**
 * Who earns from this trade: the wallet already tied to the trader on chain, or for a buy the link they came
 * through. Same rules as the contract (`_affiliateOf`), so a trade that earns nobody anything takes the direct way.
 */
export function earnerOf(a: { open: boolean; owner: string; trader: string; tied: string | null; link: string | null; isBuy: boolean }): Hex | null {
  if (!a.open) return null;
  if (a.tied && low(a.tied) !== NATIVE) return low(a.tied) === low(a.owner) ? null : (a.tied as Hex);
  if (!a.isBuy || !a.link || low(a.link) === low(a.trader) || low(a.link) === low(a.owner) || low(a.link) === NATIVE) return null;
  return a.link as Hex;
}

/** The same trade, sent through the affiliate contract. The input token needs an allowance for that contract. */
export function buildShared(a: TradeArgs & { affiliate: Hex; coin: Hex; link: Hex; trader: Hex; deadline: bigint }): { to: Hex; data: Hex; value: bigint } {
  const c = tradeCommands({ ...a, permit: undefined, heldFor: a.trader });
  const pay = a.side === "buy" ? a.money : a.coin;
  return {
    to: a.affiliate,
    data: encodeFunctionData({ abi: affiliateAbi, functionName: "trade", args: [a.coin, a.link, pay, a.amountIn, c.commands, c.inputs, a.deadline] }),
    value: c.value,
  };
}
