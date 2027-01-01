// Paying for a coin with money that is on another network. Two confirmations, and the money never leaves the buyer:
//   1. on their own network they send ETH, BNB, USDC or USDT through LI.FI, and OKB arrives in their own X Layer wallet;
//   2. that OKB buys the coin with the same router call every other CAISSON trade uses.
// There is no contract of ours in this, and nobody buys on the buyer's behalf: if they stop after step 1, they simply
// have OKB. This file prices step 1, checks every field of the answer before a wallet sees it, and follows the money.
// Pure: no "@/" aliases and no browser APIs, scripts/far-test.ts runs this same code.
import { encodeFunctionData, type Hex } from "viem";
import { CHAIN_ID, erc20Abi, NATIVE } from "./chain";

export type FarNet = { id: number; name: string; coin: string; logo: string; explorer: string; rpc: string };
/** `rpc` is only what a wallet is told when it does not know the network yet. */
export const FAR_NETS: readonly FarNet[] = [
  { id: 8453, name: "Base", coin: "ETH", logo: "/assets/logos/nets/base.svg", explorer: "https://basescan.org", rpc: "https://mainnet.base.org" },
  { id: 56, name: "BNB Chain", coin: "BNB", logo: "/assets/logos/nets/bnb.svg", explorer: "https://bscscan.com", rpc: "https://bsc-dataseed.bnbchain.org" },
  { id: 42161, name: "Arbitrum", coin: "ETH", logo: "/assets/logos/nets/arbitrum.svg", explorer: "https://arbiscan.io", rpc: "https://arb1.arbitrum.io/rpc" },
  { id: 1, name: "Ethereum", coin: "ETH", logo: "/assets/logos/nets/eth.svg", explorer: "https://etherscan.io", rpc: "https://ethereum-rpc.publicnode.com" },
];
export const netOf = (id: number) => FAR_NETS.find((n) => n.id === id)!;

/** `keep`: how much of a network's own coin stays behind for that network's gas when the whole balance is used. */
export type FarAsset = { id: string; net: number; symbol: "ETH" | "BNB" | "USDC" | "USDT"; address: Hex; decimals: number; keep: bigint };
const asset = (net: number, symbol: FarAsset["symbol"], address: string, decimals: number, keep = 0n): FarAsset => ({ id: `${net}-${symbol}`, net, symbol, address: address as Hex, decimals, keep });
export const FAR_ASSETS: readonly FarAsset[] = [
  asset(8453, "ETH", NATIVE, 18, 200_000_000_000_000n),
  asset(8453, "USDC", "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913", 6),
  asset(56, "BNB", NATIVE, 18, 1_000_000_000_000_000n),
  asset(56, "USDT", "0x55d398326f99059fF775485246999027B3197955", 18),
  asset(56, "USDC", "0x8AC76a51cc950d9822D68b83fE1Ad97B32Cd580d", 18),
  asset(42161, "ETH", NATIVE, 18, 200_000_000_000_000n),
  asset(42161, "USDC", "0xaf88d065e77c8cC2239327C5EDb3A432268e5831", 6),
  asset(42161, "USDT", "0xFd086bC7CD5C481DCC9C85ebE478A1C0b69FCbb9", 6),
  asset(1, "ETH", NATIVE, 18, 2_000_000_000_000_000n),
  asset(1, "USDC", "0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48", 6),
  asset(1, "USDT", "0xdAC17F958D2ee523a2206206994597C13D831ec7", 6),
];
export const assetOf = (id: string) => FAR_ASSETS.find((a) => a.id === id);
export const isCoin = (a: FarAsset) => a.address === NATIVE;
export const assetLogo = (a: FarAsset) => (a.symbol === "USDC" ? "/assets/logos/usdc.svg" : `/assets/logos/nets/${a.symbol.toLowerCase()}.svg`);

/** LI.FI's one entry contract, at the same address on all four networks. Money and approvals go nowhere else. */
export const LIFI_DIAMOND = "0x1231DEB6f5749EF6cE6943a275A1D3E7486F4EaE" as Hex;
const LIFI = "https://li.quest/v1";
/** LI.FI has no route for very small amounts (measured 2027-01-01: $8 works everywhere, $5 does not). */
export const MIN_USD = 8;
/** An offer that costs more than this share of the money is refused outright. */
const MAX_LOSS = 0.12;
/** An offer is signed only while it is this fresh; after that it is asked again. */
export const OFFER_MS = 45_000;

export type FarWhy = "none" | "busy" | "offline" | "odd" | "costly";
export class FarError extends Error {
  constructor(public why: FarWhy, detail = "") {
    super(detail || why);
  }
}
type Json = Record<string, unknown>;
const rec = (v: unknown): Json => (v && typeof v === "object" ? (v as Json) : {});
const eq = (a: unknown, b: string) => typeof a === "string" && a.toLowerCase() === b.toLowerCase();
const int = (v: unknown): bigint | null => (typeof v === "string" && /^(0x[0-9a-fA-F]+|\d{1,78})$/.test(v) ? BigInt(v) : null);
const num = (v: unknown) => (Number.isFinite(Number(v)) ? Number(v) : 0);

type Get = (url: string, init?: { signal?: AbortSignal }) => Promise<Response>;
async function ask(get: Get, path: string, signal?: AbortSignal): Promise<Json> {
  let r: Response;
  try {
    r = await get(LIFI + path, { signal });
  } catch (e) {
    throw new FarError("offline", String((e as Error)?.message ?? e));
  }
  const j = rec(await r.json().catch(() => null));
  if (r.ok) return j;
  if (r.status === 429) throw new FarError("busy");
  // "None of the available routes…": a bridge said no at that second. The next try often finds another one.
  throw new FarError(r.status === 404 || /^none of the/i.test(String(j.message)) ? "none" : r.status >= 500 ? "offline" : "odd", String(j.message ?? r.status));
}

export type FarOffer = {
  asset: FarAsset;
  amount: bigint;
  /** OKB that arrives on X Layer: expected, and the least LI.FI accepts to deliver. */
  okb: bigint;
  okbMin: bigint;
  /** What the crossing costs, all fees and rate differences together. */
  costUsd: number;
  inUsd: number;
  /** The origin network's own fee, paid on top in its coin. */
  gasUsd: number;
  seconds: number;
  via: string;
  tx: { chainId: number; to: Hex; data: Hex; value: bigint };
  at: number;
};

/** A price for sending `amount` of `a` to the same wallet's OKB on X Layer, with the transaction that does it. */
export async function farOffer(get: Get, a: FarAsset, wallet: Hex, amount: bigint, now: number, signal?: AbortSignal): Promise<FarOffer> {
  const q = new URLSearchParams({ fromChain: String(a.net), toChain: String(CHAIN_ID), fromToken: a.address, toToken: NATIVE, fromAmount: amount.toString(), fromAddress: wallet, toAddress: wallet, slippage: "0.01" });
  const path = `/quote?${q}`;
  const j = await ask(get, path, signal).catch((e) => {
    if (e instanceof FarError && /^none of the/i.test(e.message)) return ask(get, path, signal);
    throw e;
  });
  return checkOffer(j, a, wallet, amount, now);
}

/**
 * Every LI.FI bridge call starts with the same record: (id, bridge, integrator, referrer, sendingAsset, receiver,
 * minAmount, destinationChain, hasSourceSwaps, hasDestinationCall). Read from the calldata itself, null if it is not there.
 */
function bridgeData(data: string): { receiver: string; chain: bigint; call: boolean } | null {
  if (!/^0x[0-9a-fA-F]{8}([0-9a-fA-F]{64}){11,}/.test(data)) return null;
  const word = (byte: number) => data.slice(10 + byte * 2, 10 + byte * 2 + 64);
  const at = BigInt(`0x${word(0)}`);
  if (at % 32n !== 0n || at > BigInt(data.length)) return null;
  const f = (i: number) => word(Number(at) + i * 32);
  if (f(9).length !== 64 || !/^0{24}/.test(f(5))) return null;
  return { receiver: `0x${f(5).slice(24)}`, chain: BigInt(`0x${f(7)}`), call: BigInt(`0x${f(9)}`) !== 0n };
}

/** Refuses any answer that is not exactly "this much of this asset, from this wallet, to its own OKB on X Layer". */
export function checkOffer(j: Json, a: FarAsset, wallet: Hex, amount: bigint, now: number): FarOffer {
  const no = (what: string): never => { throw new FarError("odd", what); };
  const act = rec(j.action), est = rec(j.estimate), tx = rec(j.transactionRequest);
  const from = rec(act.fromToken), to = rec(act.toToken);
  if (num(act.fromChainId) !== a.net || num(from.chainId) !== a.net || !eq(from.address, a.address)) no("another asset");
  if (num(act.toChainId) !== CHAIN_ID || num(to.chainId) !== CHAIN_ID || !eq(to.address, NATIVE)) no("not OKB on X Layer");
  if (!eq(act.fromAddress, wallet) || !eq(act.toAddress, wallet)) no("another wallet");
  if (int(act.fromAmount) !== amount) no("another amount");
  const okb = int(est.toAmount), okbMin = int(est.toAmountMin);
  if (okb === null || okbMin === null || okbMin <= 0n || okbMin > okb || okbMin * 100n < okb * 97n) return no("no fair minimum");
  const value = int(tx.value) ?? 0n;
  const data = tx.data;
  if (num(tx.chainId) !== a.net || !eq(tx.to, LIFI_DIAMOND) || (tx.from !== undefined && !eq(tx.from, wallet))) no("a transaction for somewhere else");
  if (value !== (isCoin(a) ? amount : 0n)) no("the transaction carries another amount");
  if (!isCoin(a) && !eq(est.approvalAddress, LIFI_DIAMOND)) no("an approval for another contract");
  // what will really be signed has to say the same
  const inside = typeof data === "string" ? bridgeData(data) : null;
  if (!inside || !eq(inside.receiver, wallet)) return no("the receiver is not this wallet");
  if (inside.chain !== BigInt(CHAIN_ID) || inside.call) return no("the transaction crosses to somewhere else");
  const inUsd = num(est.fromAmountUSD), outUsd = num(est.toAmountUSD);
  if (inUsd > 0 && outUsd > 0 && (inUsd - outUsd) / inUsd > MAX_LOSS) throw new FarError("costly");
  return { asset: a, amount, okb, okbMin, costUsd: Math.max(0, inUsd - outUsd), inUsd, gasUsd: (Array.isArray(est.gasCosts) ? est.gasCosts : []).reduce((s: number, g) => s + num(rec(g).amountUSD), 0), seconds: num(est.executionDuration), via: String(rec(j.toolDetails).name ?? j.tool ?? ""), tx: { chainId: a.net, to: LIFI_DIAMOND, data: data as Hex, value }, at: now };
}

/** Approvals a token needs first: exactly the amount, never more. Old USDT refuses to change a leftover allowance, so that goes to zero first. */
export function farApprovals(a: FarAsset, amount: bigint, allowance: bigint): { to: Hex; data: Hex }[] {
  if (isCoin(a) || allowance >= amount) return [];
  const approve = (x: bigint) => ({ to: a.address, data: encodeFunctionData({ abi: erc20Abi, functionName: "approve", args: [LIFI_DIAMOND, x] }) });
  return allowance > 0n && a.id === "1-USDT" ? [approve(0n), approve(amount)] : [approve(amount)];
}

export type FarState = { at: "crossing" } | { at: "arrived"; okb: bigint; hash: string | null } | { at: "returned" } | { at: "stuck" };

/** Where the money is. Anything LI.FI does not say clearly counts as still crossing. */
export async function farState(get: Get, hash: Hex, net: number, signal?: AbortSignal): Promise<FarState> {
  let j: Json;
  try {
    j = await ask(get, `/status?${new URLSearchParams({ txHash: hash, fromChain: String(net), toChain: String(CHAIN_ID) })}`, signal);
  } catch (e) {
    if (e instanceof FarError && (e.why === "none" || e.why === "odd")) return { at: "crossing" }; // not seen by LI.FI yet
    throw e;
  }
  // LI.FI also matches by its own ids: an answer about somebody else's transfer says nothing about this one
  if (!eq(rec(j.sending).txHash, hash)) return { at: "crossing" };
  const sub = String(j.substatus ?? "");
  if (j.status === "DONE") {
    if (sub === "REFUNDED") return { at: "returned" };
    const got = rec(j.receiving), token = rec(got.token), okb = int(got.amount);
    if (num(got.chainId) === CHAIN_ID && eq(token.address, NATIVE) && okb) return { at: "arrived", okb, hash: typeof got.txHash === "string" ? got.txHash : null };
    return { at: "stuck" };
  }
  if (j.status === "FAILED") return sub === "REFUND_IN_PROGRESS" ? { at: "crossing" } : { at: "stuck" };
  return { at: "crossing" };
}

/** LI.FI's own page about one transfer, for the rare case somebody has to look. */
export const farPage = (hash: string) => `https://scan.li.fi/tx/${hash}`;

/** A payment that is on its way, kept in the browser so a closed tab loses nothing. */
export type FarTrip = { wallet: Hex; coin: Hex; symbol: string; asset: string; amount: string; hash: Hex; sentAt: number; seconds: number; okbMin: string; before: string; okb?: string; state: FarState["at"] | "failed" };
