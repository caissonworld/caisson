// Shapes of what /api/x returns (bigints arrive as decimal strings).
import type { Hex } from "./chain";

export type Coin = {
  address: Hex; creator: Hex; quote: Hex; poolId: Hex; name: string; symbol: string; metadataUri: string;
  createdAt: string; startMcap: string; firstBuy: string;
  taxBps: number; platformBps: number; dividend: boolean; holderBps: number; burnBps: number; antiSnipe: boolean;
  startPriceE18: string; priceE18: string; athPriceE18: string;
  volume: string; trades: number; buys: number; sells: number; taxTotal: string;
  creatorEarned: string; holdersEarned: string; burnEarned: string; platformEarned: string; buybackSpent: string; tokensBurned: string;
  graduatedAt: string | null; lastTradeAt: string;
  quoteSymbol: string; quoteName?: string; quoteKind?: "native" | "stable" | "stock" | "meme"; quoteDecimals?: number; quoteUsd?: number; spark: number[]; change24h: number; volume24h: string; trades24h: number; holders: number;
  mcap: string; mcapUsd: number; priceUsd: number; volumeUsd: number; volume24hUsd: number; creatorEarnedUsd: number;
  graduated: boolean; progress: number; boostedUntil: string | null;
  /** Share of the creator's tax that goes to affiliates, in basis points. 0 = not shared. */
  affiliateBps: number; affiliateEarned: string;
  // added by /api/x from the coin's metadata (and the creator's later profile edits on the coin page)
  image: string | null; description: string; category: string; links: Partial<Record<"website" | "x" | "telegram", string>>;
  profileEditedAt?: number | null;
};

export type Trade = {
  id: string; coin: Hex; trader: Hex; isBuy: boolean; quoteAmount: string; tokenAmount: string; tax: string; priceE18: string;
  timestamp: string; blockNumber: string; txHash: Hex; firstBuy: boolean;
};
export type TapeTrade = Trade & { quoteUsd: number; coinInfo: { address: Hex; name: string; symbol: string; quote: Hex; image: string | null } };

export type Candle = { t: number; open: string; high: string; low: string; close: string; volume: string; trades: number };
export type Holder = { address: Hex; balance: string; share: number; tag?: "creator" | "burned" | "pool" | "contract"; dividendOwed: string | null };
export type BoostRow = { id: string; coin: Hex; buyer: Hex; slot: number; planId: number; start: string; end: string; price: string; timestamp: string; txHash: Hex; coinInfo?: Coin | null };

export type CoinDetail = {
  coin: Coin;
  unclaimed: { creatorFees: string | null; holderReserve: string | null; burnReserve: string | null };
  boosts: BoostRow[];
};

export type Stats = {
  okbUsd: number; coins: number; dividendCoins: number; boostRevenue: string; boostRevenueUsd: number; trades: number; holderPositions: number;
  volumeUsd: number; taxUsd: number; creatorEarnedUsd: number; affiliateEarnedUsd: number; holdersEarnedUsd: number; burnEarnedUsd: number; platformEarnedUsd: number;
  volume24hUsd: number; trades24h: number; series: { t: number; volumeUsd: number; launches: number }[];
  perQuote: { id: string; symbol?: string; kind?: "native" | "stable" | "stock" | "meme"; decimals?: number; usd?: number; coins: number; trades: number; volume: string; taxTotal: string; creatorEarned: string; holdersEarned: string; burnEarned: string; platformEarned: string }[];
};

export type Terms = {
  now: string; platformShareBps: number; scheduled: { bps: number; effectiveAt: string } | null; paused: boolean;
  treasury: Hex | null; keeper: Hex | null;
  quotes: { quote: Hex; symbol: string; name?: string; kind?: "native" | "stable" | "stock" | "meme"; decimals?: number; usd?: number; enabled: boolean | null; mcapLow: string | null; mcapHigh: string | null; firstBuyLow: string | null; firstBuyHigh: string | null }[];
  limits: { maxPlatformBps: number; increaseDelaySeconds: number; taxBps: number[]; snipeWindowSeconds: number; snipeMaxShare: number };
  history: { id: string; kind: "CHANGED" | "SCHEDULED" | "CANCELLED"; bps: number; effectiveAt: string | null; timestamp: string; txHash: Hex }[];
  contracts: { launcher: Hex; hook: Hex; boost: Hex; poolManager: Hex; affiliate: Hex | null };
};

export type Boosts = {
  now: string; active: BoostRow[]; queued: BoostRow[];
  plans: { id: number; duration: number; price: string }[]; next: { slot: number; start: string } | null;
};

/** One wallet on a board. move = places won (+) or lost (-) since the period before, null = was not on it. */
export type Standing = {
  address: Hex; usd: number; trades: number; coins: number; move: number | null;
  top: { coin: Hex; coinInfo: { address: Hex; name: string; symbol: string; image: string | null } }[];
  /** Affiliates only: different traders who came through their links. */
  traders?: number;
};
export type Leaderboard = {
  since: string;
  creators: (Standing & { earnedUsd: number })[]; traders: (Standing & { volumeUsd: number })[]; affiliates: Standing[];
  totals: Record<"creators" | "traders" | "affiliates", { people: number; usd: number; before: number }>;
};

export type Portfolio = {
  okbUsd: number; totalUsd: number; dividendsUsd: number;
  positions: { coin: Coin; balance: string; value: string; valueUsd: number; dividendOwed: string | null; dividendOwedUsd: number | null }[];
  trades: Trade[];
  claims: Claim[];
};
export type Claim = { id: string; coin: Hex | null; quote: Hex; who: Hex; kind: "CREATOR" | "AFFILIATE" | "PLATFORM" | "DIVIDEND" | "BUYBACK"; amount: string; tokens: string | null; timestamp: string; txHash: Hex };
export type CreatorView = {
  okbUsd: number; earnedUsd: number; unclaimedUsd: number;
  coins: (Coin & { unclaimed: string | null; unclaimedUsd: number | null })[];
  claims: Claim[];
};

export type AffiliateView = {
  okbUsd: number; earnedUsd: number; unclaimedUsd: number; traders: number;
  rows: { coin: Coin; earned: string; earnedUsd: number; unclaimed: string | null; unclaimedUsd: number | null; trades: number; traders: number }[];
  trades: { id: string; coin: Hex; affiliate: Hex; trader: Hex; isBuy: boolean; amount: string; timestamp: string; txHash: Hex }[];
  claims: Claim[];
};

export type ScanStatus = "pass" | "warn" | "unknown" | "info";
export type ScanResult = {
  address: Hex; scannedAt: number;
  token: { name: string | null; symbol: string | null; decimals: number | null; totalSupply: string | null; isContract: boolean };
  caisson: boolean;
  market: { priceUsd: number | null; fdvUsd: number | null; liquidityUsd: number | null; volume24hUsd: number | null; pools: { address: string; name: string; dex: string; reserveUsd: number; createdAt: string | null }[] };
  holders: { count: number | null; top10Pct: number | null; source: string | null };
  lookalikes: { address: string; name: string; symbol: string; source: string }[];
  checks: { id: string; group: "contract" | "liquidity" | "holders" | "activity" | "names"; status: ScanStatus; title: string; detail: string }[];
  summary: { warn: number; unknown: number; pass: number };
};

// ---- every token on X Layer (/app/trade), served by server/src/market.ts
export type MarketKind = "major" | "stock" | "meme";
export type MarketRow = {
  address: Hex; symbol: string; name: string; logo: boolean; listed: boolean; kind: MarketKind; decimals: number;
  priceUsd: number; change1h: number | null; change24h: number | null; volume24hUsd: number; liquidityUsd: number;
  fdvUsd: number | null; mcapUsd: number | null; buys24h: number; sells24h: number; traders24h: number; createdAt: number;
  pool: string; dex: string; quote: string;
};
export type MarketList = { at: number; live: boolean; okbUsd: number; tokens: MarketRow[] };
export type MarketBar = { t: number; o: number; h: number; l: number; c: number; v: number; n: number };
export type MarketTrade = { id: string; tx: Hex; at: number; buy: boolean; usd: number; amount: number; priceUsd: number; trader: string | null };
