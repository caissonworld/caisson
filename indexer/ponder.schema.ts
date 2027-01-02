import { index, onchainTable } from 'ponder';

/**
 * One row per CAISSON coin. Quote amounts are in the coin's own quote asset (native OKB: 18 decimals, USDC: 6).
 * priceE18 = quote units per WHOLE token x 1e18 (so the market cap in quote units = priceE18 / 1e9).
 */
export const coin = onchainTable(
  'coin',
  (t) => ({
    address: t.hex().primaryKey(),
    creator: t.hex().notNull(),
    quote: t.hex().notNull(), // 0x0 = native OKB
    poolId: t.hex().notNull(),
    name: t.text().notNull(),
    symbol: t.text().notNull(),
    metadataUri: t.text().notNull(),
    createdAt: t.bigint().notNull(),
    createdBlock: t.bigint().notNull(),
    // Terms fixed at launch (LaunchTerms).
    startMcap: t.bigint().notNull(),
    firstBuy: t.bigint().notNull(),
    taxBps: t.integer().notNull(),
    platformBps: t.integer().notNull(),
    dividend: t.boolean().notNull(),
    holderBps: t.integer().notNull(),
    burnBps: t.integer().notNull(),
    antiSnipe: t.boolean().notNull(),
    // Live figures.
    startPriceE18: t.bigint().notNull(),
    priceE18: t.bigint().notNull(),
    athPriceE18: t.bigint().notNull(),
    volume: t.bigint().notNull(), // gross quote, both sides
    trades: t.integer().notNull(),
    buys: t.integer().notNull(),
    sells: t.integer().notNull(),
    taxTotal: t.bigint().notNull(),
    creatorEarned: t.bigint().notNull(),
    holdersEarned: t.bigint().notNull(),
    burnEarned: t.bigint().notNull(),
    platformEarned: t.bigint().notNull(),
    buybackSpent: t.bigint().notNull(),
    tokensBurned: t.bigint().notNull(), // by buyback-and-burn (18 decimals)
    affiliateOpen: t.boolean().notNull(), // the creator shares part of the creator tax with affiliates right now
    affiliateBps: t.integer().notNull(), // the share last set (of the creator tax); counts only while open
    affiliateOwner: t.hex(), // who opened the offer and gets the creator role back
    affiliateEarned: t.bigint().notNull(), // part of creatorEarned that was booked to affiliates
    graduatedAt: t.bigint(), // null until the market cap first crosses the graduation mark
    lastTradeAt: t.bigint().notNull(),
  }),
  (table) => ({
    creatorIdx: index().on(table.creator),
    createdIdx: index().on(table.createdAt),
    poolIdx: index().on(table.poolId),
  }),
);

/** Every swap on a CAISSON pool (hook Swapped). quoteAmount is the trader's gross: paid incl. tax / before tax. */
export const trade = onchainTable(
  'trade',
  (t) => ({
    id: t.text().primaryKey(),
    coin: t.hex().notNull(),
    trader: t.hex().notNull(),
    isBuy: t.boolean().notNull(),
    quoteAmount: t.bigint().notNull(),
    tokenAmount: t.bigint().notNull(),
    tax: t.bigint().notNull(),
    priceE18: t.bigint().notNull(),
    timestamp: t.bigint().notNull(),
    blockNumber: t.bigint().notNull(),
    txHash: t.hex().notNull(),
    firstBuy: t.boolean().notNull(), // the creator's tax-free buy inside the launch transaction
  }),
  (table) => ({
    coinIdx: index().on(table.coin),
    timeIdx: index().on(table.timestamp),
    coinTimeIdx: index().on(table.coin, table.timestamp),
    traderIdx: index().on(table.trader),
  }),
);

/** Coin balance per (coin, holder), from Transfer events. Contracts (PoolManager, burn address) are holders too. */
export const balance = onchainTable(
  'balance',
  (t) => ({
    id: t.text().primaryKey(),
    coin: t.hex().notNull(),
    holder: t.hex().notNull(),
    amount: t.bigint().notNull(),
  }),
  (table) => ({ coinIdx: index().on(table.coin), holderIdx: index().on(table.holder) }),
);

/** Who brought a trader to a coin (the trader's first buy through a link; never replaced). */
export const referral = onchainTable(
  'referral',
  (t) => ({
    id: t.text().primaryKey(), // coin-trader
    coin: t.hex().notNull(),
    trader: t.hex().notNull(),
    affiliate: t.hex().notNull(),
    timestamp: t.bigint().notNull(),
  }),
  (table) => ({ affiliateIdx: index().on(table.affiliate), coinIdx: index().on(table.coin) }),
);

/** Every trade that earned an affiliate something, in the coin's quote asset. */
export const referralTrade = onchainTable(
  'referral_trade',
  (t) => ({
    id: t.text().primaryKey(),
    coin: t.hex().notNull(),
    affiliate: t.hex().notNull(),
    trader: t.hex().notNull(),
    isBuy: t.boolean().notNull(),
    amount: t.bigint().notNull(),
    timestamp: t.bigint().notNull(),
    txHash: t.hex().notNull(),
  }),
  (table) => ({ affiliateIdx: index().on(table.affiliate, table.timestamp), coinIdx: index().on(table.coin, table.timestamp) }),
);

/** Payouts. kind: CREATOR | AFFILIATE | PLATFORM | DIVIDEND | BUYBACK (amount = quote spent, tokens = coins burned). */
export const claim = onchainTable(
  'claim',
  (t) => ({
    id: t.text().primaryKey(),
    coin: t.hex(),
    quote: t.hex().notNull(),
    who: t.hex().notNull(),
    kind: t.text().notNull(),
    amount: t.bigint().notNull(),
    tokens: t.bigint(),
    timestamp: t.bigint().notNull(),
    txHash: t.hex().notNull(),
  }),
  (table) => ({ whoIdx: index().on(table.who), coinIdx: index().on(table.coin) }),
);

/** Public history of the platform share (Terms page). kind: CHANGED | SCHEDULED | CANCELLED. */
export const shareEvent = onchainTable('share_event', (t) => ({
  id: t.text().primaryKey(),
  kind: t.text().notNull(),
  bps: t.integer().notNull(),
  effectiveAt: t.bigint(), // SCHEDULED only
  timestamp: t.bigint().notNull(),
  txHash: t.hex().notNull(),
}));

/** Launcher settings as last emitted (single row "launcher" + one row per quote). */
export const setting = onchainTable('setting', (t) => ({
  id: t.text().primaryKey(), // "launcher" | quote address
  enabled: t.boolean(),
  mcapLow: t.bigint(),
  mcapHigh: t.bigint(),
  firstBuyLow: t.bigint(),
  firstBuyHigh: t.bigint(),
  platformBps: t.integer(),
  pendingBps: t.integer(),
  pendingAt: t.bigint(),
  treasury: t.hex(),
  keeper: t.hex(),
  paused: t.boolean(),
  updatedAt: t.bigint().notNull(),
}));

/** Boost purchases (public schedule). */
export const boost = onchainTable(
  'boost',
  (t) => ({
    id: t.text().primaryKey(),
    coin: t.hex().notNull(),
    buyer: t.hex().notNull(),
    slot: t.integer().notNull(),
    planId: t.integer().notNull(),
    start: t.bigint().notNull(),
    end: t.bigint().notNull(),
    price: t.bigint().notNull(),
    timestamp: t.bigint().notNull(),
    txHash: t.hex().notNull(),
  }),
  (table) => ({ coinIdx: index().on(table.coin), endIdx: index().on(table.end) }),
);

/** Boost plans as last set by the owner. */
export const boostPlan = onchainTable('boost_plan', (t) => ({
  id: t.integer().primaryKey(),
  duration: t.integer().notNull(),
  price: t.bigint().notNull(),
}));

/** Platform totals per quote asset (id = quote address) plus a coin counter in row "all" (volume fields unused). */
export const stats = onchainTable('stats', (t) => ({
  id: t.text().primaryKey(),
  coins: t.integer().notNull(),
  dividendCoins: t.integer().notNull(),
  trades: t.integer().notNull(),
  volume: t.bigint().notNull(),
  taxTotal: t.bigint().notNull(),
  creatorEarned: t.bigint().notNull(),
  holdersEarned: t.bigint().notNull(),
  burnEarned: t.bigint().notNull(),
  platformEarned: t.bigint().notNull(),
  affiliateEarned: t.bigint().notNull(), // part of creatorEarned
  boostRevenue: t.bigint().notNull(), // native OKB, row "all"
}));
