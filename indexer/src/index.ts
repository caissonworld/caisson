import { ponder, type Context } from 'ponder:registry';
import { balance, boost, boostPlan, claim, coin, referral, referralTrade, setting, shareEvent, stats, trade } from 'ponder:schema';
import { parseAbi, parseEventLogs, type Log } from 'viem';
import { caissonTokenAbi } from '../../shared/abi';
import { getDeployment, networkName, NATIVE, XLAYER } from '../../shared/deployments';
import { graduateAt } from '../../shared/quotes';
import { openSqrtPrice, priceE18FromSqrt } from './v4price';

const d = getDeployment(networkName());
const POOL_MANAGER = d.poolManager.toLowerCase();
const LAUNCHER = d.launcher.toLowerCase();
const AFFILIATE = d.affiliate?.toLowerCase();
const ZERO = 0n;
const BPS = 10_000n;
const E9 = 10n ** 9n;


const poolManagerAbi = parseAbi([
  'event Swap(bytes32 indexed id, address indexed sender, int128 amount0, int128 amount1, uint160 sqrtPriceX96, uint128 liquidity, int24 tick, uint24 fee)',
]);
const stateViewAbi = parseAbi([
  'function getSlot0(bytes32 poolId) view returns (uint160 sqrtPriceX96, int24 tick, uint24 protocolFee, uint24 lpFee)',
]);

type Ctx = Context;
type Hex = `0x${string}`;
const lower = (a: string) => a.toLowerCase() as Hex;
/** Pools sort their two currencies by address: native OKB (0x0) is always currency0. */
const tokenIs0 = (token: string, quote: string) => token.toLowerCase() < quote.toLowerCase();

/** Same rounding as CaissonTax.split: platform off the top, then holders and burn, creator takes the rest. */
function split(tax: bigint, platformBps: number, holderBps: number, burnBps: number) {
  const platform = (tax * BigInt(platformBps)) / BPS;
  const rest = tax - platform;
  const holders = (rest * BigInt(holderBps)) / BPS;
  const burn = (rest * BigInt(burnBps)) / BPS;
  return { platform, holders, burn, creator: rest - holders - burn };
}

type StatsDelta = Partial<{
  coins: number;
  dividendCoins: number;
  trades: number;
  volume: bigint;
  taxTotal: bigint;
  creatorEarned: bigint;
  holdersEarned: bigint;
  burnEarned: bigint;
  platformEarned: bigint;
  affiliateEarned: bigint;
  boostRevenue: bigint;
}>;

async function bumpStats(context: Ctx, id: string, s: StatsDelta) {
  await context.db
    .insert(stats)
    .values({
      id,
      coins: s.coins ?? 0,
      dividendCoins: s.dividendCoins ?? 0,
      trades: s.trades ?? 0,
      volume: s.volume ?? ZERO,
      taxTotal: s.taxTotal ?? ZERO,
      creatorEarned: s.creatorEarned ?? ZERO,
      holdersEarned: s.holdersEarned ?? ZERO,
      burnEarned: s.burnEarned ?? ZERO,
      platformEarned: s.platformEarned ?? ZERO,
      affiliateEarned: s.affiliateEarned ?? ZERO,
      boostRevenue: s.boostRevenue ?? ZERO,
    })
    .onConflictDoUpdate((r) => ({
      coins: r.coins + (s.coins ?? 0),
      dividendCoins: r.dividendCoins + (s.dividendCoins ?? 0),
      trades: r.trades + (s.trades ?? 0),
      volume: r.volume + (s.volume ?? ZERO),
      taxTotal: r.taxTotal + (s.taxTotal ?? ZERO),
      creatorEarned: r.creatorEarned + (s.creatorEarned ?? ZERO),
      holdersEarned: r.holdersEarned + (s.holdersEarned ?? ZERO),
      burnEarned: r.burnEarned + (s.burnEarned ?? ZERO),
      platformEarned: r.platformEarned + (s.platformEarned ?? ZERO),
      affiliateEarned: r.affiliateEarned + (s.affiliateEarned ?? ZERO),
      boostRevenue: r.boostRevenue + (s.boostRevenue ?? ZERO),
    }));
}

type SettingPatch = Partial<Omit<typeof setting.$inferInsert, 'id' | 'updatedAt'>>;

async function patchSetting(context: Ctx, id: string, patch: SettingPatch, at: bigint) {
  await context.db
    .insert(setting)
    .values({ id, ...patch, updatedAt: at })
    .onConflictDoUpdate(() => ({ ...patch, updatedAt: at }));
}

/**
 * The pool's price right after a swap: the PoolManager's own Swap log for this pool just before `logIndex`
 * (exact even with several swaps in one transaction), else StateView slot0 at the event's block.
 */
async function priceAt(context: Ctx, logs: Log[], c: { address: Hex; quote: Hex; poolId: Hex }, logIndex: number) {
  const swaps = parseEventLogs({ abi: poolManagerAbi, eventName: 'Swap', logs }).filter(
    (l) => l.address.toLowerCase() === POOL_MANAGER && l.args.id.toLowerCase() === c.poolId.toLowerCase() && l.logIndex < logIndex,
  );
  let sqrtP = swaps[swaps.length - 1]?.args.sqrtPriceX96;
  if (sqrtP === undefined) {
    [sqrtP] = await context.client.readContract({
      abi: stateViewAbi,
      address: XLAYER.stateView,
      functionName: 'getSlot0',
      args: [c.poolId],
    });
  }
  return priceE18FromSqrt(sqrtP, tokenIs0(c.address, c.quote));
}

/**
 * Who really traded: the wallet the coins went to (buy) or came from (sell) through the PoolManager in this
 * transaction, followed through a forwarding contract (a router or aggregator passing the same amount on).
 * tx.from would credit bundlers and relayers instead. Null when the transaction has no such transfer.
 */
function traderOf(logs: Log[], token: Hex, isBuy: boolean, amount: bigint, logIndex: number): Hex | null {
  const moves = parseEventLogs({ abi: caissonTokenAbi, eventName: 'Transfer', logs })
    .filter((l) => l.address.toLowerCase() === token.toLowerCase())
    .map((l) => ({ from: lower(l.args.from), to: lower(l.args.to), value: l.args.value, at: l.logIndex }));
  const legs = moves.filter((m) => (isBuy ? m.from === POOL_MANAGER : m.to === POOL_MANAGER));
  const nearest = (xs: typeof moves) => xs.sort((a, b) => Math.abs(a.at - logIndex) - Math.abs(b.at - logIndex))[0];
  let leg = nearest(legs.filter((m) => m.value === amount)) ?? nearest(legs);
  if (!leg) return null;
  const end = (a: string) => a === POOL_MANAGER || a === NATIVE;
  for (let hop = 0; hop < 3; hop++) {
    const { from, to, at, value } = leg;
    const next = isBuy
      ? moves.find((m) => m.from === to && m.at > at && m.value === value && !end(m.to))
      : [...moves].reverse().find((m) => m.to === from && m.at < at && m.value === value && !end(m.from));
    if (!next) break;
    leg = next;
  }
  return isBuy ? leg.to : leg.from;
}

// ------------------------------------------------------------------ launches

ponder.on('CaissonLauncher:Launched', async ({ event, context }) => {
  const { token, creator, poolId, quote, name, symbol, metadataURI, startMarketCap, firstBuy } = event.args;
  const is0 = tokenIs0(token, quote);
  const startPriceE18 = priceE18FromSqrt(openSqrtPrice(startMarketCap, is0), is0);
  await context.db.insert(coin).values({
    address: token,
    creator,
    quote: lower(quote),
    poolId,
    name,
    symbol,
    metadataUri: metadataURI,
    createdAt: event.block.timestamp,
    createdBlock: event.block.number,
    startMcap: startMarketCap,
    firstBuy,
    // Filled by LaunchTerms, emitted right after in the same transaction.
    taxBps: 0,
    platformBps: 0,
    dividend: false,
    holderBps: 0,
    burnBps: 0,
    antiSnipe: false,
    startPriceE18,
    priceE18: startPriceE18,
    athPriceE18: startPriceE18,
    volume: ZERO,
    trades: 0,
    buys: 0,
    sells: 0,
    taxTotal: ZERO,
    creatorEarned: ZERO,
    holdersEarned: ZERO,
    burnEarned: ZERO,
    platformEarned: ZERO,
    buybackSpent: ZERO,
    tokensBurned: ZERO,
    affiliateOpen: false,
    affiliateBps: 0,
    affiliateOwner: null,
    affiliateEarned: ZERO,
    graduatedAt: null,
    lastTradeAt: event.block.timestamp,
  });
  await bumpStats(context, 'all', { coins: 1 });
  await bumpStats(context, lower(quote), { coins: 1 });
});

ponder.on('CaissonLauncher:LaunchTerms', async ({ event, context }) => {
  const { token, taxBps, platformBps, dividend, holderBps, burnBps, antiSnipe } = event.args;
  const row = await context.db.update(coin, { address: token }).set({
    taxBps,
    platformBps,
    dividend,
    holderBps,
    burnBps,
    antiSnipe,
  });
  if (dividend) {
    await bumpStats(context, 'all', { dividendCoins: 1 });
    await bumpStats(context, row.quote, { dividendCoins: 1 });
  }
});

ponder.on('CaissonLauncher:CreatorChanged', async ({ event, context }) => {
  // An open affiliate offer holds the creator role for the creator, who stays the coin's creator everywhere here.
  const { token, next } = event.args;
  const open = next.toLowerCase() === AFFILIATE;
  await context.db.update(coin, { address: token }).set((r) => ({ affiliateOpen: open, creator: open ? (r.affiliateOwner ?? r.creator) : next }));
});

// ------------------------------------------------------------------ affiliates

ponder.on('CaissonAffiliate:Opened', async ({ event, context }) => {
  await context.db.update(coin, { address: event.args.coin }).set({ affiliateOwner: event.args.owner, affiliateBps: event.args.bps });
});

ponder.on('CaissonAffiliate:ShareChanged', async ({ event, context }) => {
  await context.db.update(coin, { address: event.args.coin }).set({ affiliateBps: event.args.bps });
});

ponder.on('CaissonAffiliate:Brought', async ({ event, context }) => {
  const { coin: token, trader, affiliate } = event.args;
  await context.db.insert(referral).values({ id: `${token}-${trader}`.toLowerCase(), coin: token, trader, affiliate, timestamp: event.block.timestamp }).onConflictDoNothing();
});

ponder.on('CaissonAffiliate:Earned', async ({ event, context }) => {
  const { coin: token, affiliate, trader, isBuy, amount } = event.args;
  await context.db.insert(referralTrade).values({ id: event.id, coin: token, affiliate, trader, isBuy, amount, timestamp: event.block.timestamp, txHash: event.transaction.hash });
  const row = await context.db.update(coin, { address: token }).set((r) => ({ affiliateEarned: r.affiliateEarned + amount }));
  await bumpStats(context, row.quote, { affiliateEarned: amount });
});

ponder.on('CaissonAffiliate:Claimed', async ({ event, context }) => {
  const row = await context.db.find(coin, { address: event.args.coin });
  await context.db.insert(claim).values({
    id: event.id,
    coin: event.args.coin,
    quote: row?.quote ?? NATIVE,
    who: event.args.affiliate,
    kind: 'AFFILIATE',
    amount: event.args.amount,
    timestamp: event.block.timestamp,
    txHash: event.transaction.hash,
  });
});

ponder.on('CaissonAffiliate:OwnerPaid', async ({ event, context }) => {
  const row = await context.db.find(coin, { address: event.args.coin });
  await context.db.insert(claim).values({
    id: event.id,
    coin: event.args.coin,
    quote: row?.quote ?? NATIVE,
    who: event.args.owner,
    kind: 'CREATOR',
    amount: event.args.amount,
    timestamp: event.block.timestamp,
    txHash: event.transaction.hash,
  });
});

// ------------------------------------------------------------------ trades

ponder.on('CaissonHook:Swapped', async ({ event, context }) => {
  const { token, sender, isBuy, quoteAmount, tokenAmount, tax } = event.args;
  if (tokenAmount === ZERO) return;
  const row = await context.db.find(coin, { address: token });
  if (!row) return;
  const firstBuy = sender.toLowerCase() === LAUNCHER;
  // Pool side -> trader side gross: a buyer paid pool + tax; a seller's gross is the pool output.
  const gross = isBuy ? quoteAmount + tax : quoteAmount;
  const { logs } = await context.client.getTransactionReceipt({ hash: event.transaction.hash });
  const priceE18 = await priceAt(context, logs, row, event.log.logIndex);
  const s = split(tax, row.platformBps, row.holderBps, row.burnBps);
  const trader = firstBuy ? row.creator : (traderOf(logs, token, isBuy, tokenAmount, event.log.logIndex) ?? event.transaction.from);
  await context.db.insert(trade).values({
    id: event.id,
    coin: token,
    trader,
    isBuy,
    quoteAmount: gross,
    tokenAmount,
    tax,
    priceE18,
    timestamp: event.block.timestamp,
    blockNumber: event.block.number,
    txHash: event.transaction.hash,
    firstBuy,
  });
  // market cap in quote units that counts as graduated: about $60K (700 OKB, 60,000 USDC, a fixed number per stock or meme coin)
  const mark = graduateAt(row.quote);
  const graduates = row.graduatedAt === null && mark !== undefined && priceE18 / E9 >= mark;
  await context.db.update(coin, { address: token }).set((r) => ({
    priceE18,
    athPriceE18: priceE18 > r.athPriceE18 ? priceE18 : r.athPriceE18,
    volume: r.volume + gross,
    trades: r.trades + 1,
    buys: r.buys + (isBuy ? 1 : 0),
    sells: r.sells + (isBuy ? 0 : 1),
    taxTotal: r.taxTotal + tax,
    creatorEarned: r.creatorEarned + s.creator,
    holdersEarned: r.holdersEarned + s.holders,
    burnEarned: r.burnEarned + s.burn,
    platformEarned: r.platformEarned + s.platform,
    lastTradeAt: event.block.timestamp,
    ...(graduates ? { graduatedAt: event.block.timestamp } : {}),
  }));
  await bumpStats(context, row.quote, {
    trades: 1,
    volume: gross,
    taxTotal: tax,
    creatorEarned: s.creator,
    holdersEarned: s.holders,
    burnEarned: s.burn,
    platformEarned: s.platform,
  });
});

ponder.on('CaissonHook:BuybackBurned', async ({ event, context }) => {
  const { token, quoteSpent, tokensBurned } = event.args;
  const row = await context.db.find(coin, { address: token });
  if (!row) return;
  // The hook's own swap does not emit Swapped; read the new price from the PoolManager's Swap log.
  const { logs } = await context.client.getTransactionReceipt({ hash: event.transaction.hash });
  const priceE18 = await priceAt(context, logs, row, event.log.logIndex);
  await context.db.update(coin, { address: token }).set((r) => ({
    priceE18,
    athPriceE18: priceE18 > r.athPriceE18 ? priceE18 : r.athPriceE18,
    buybackSpent: r.buybackSpent + quoteSpent,
    tokensBurned: r.tokensBurned + tokensBurned,
  }));
  await context.db.insert(claim).values({
    id: event.id,
    coin: token,
    quote: row.quote,
    who: event.transaction.from,
    kind: 'BUYBACK',
    amount: quoteSpent,
    tokens: tokensBurned,
    timestamp: event.block.timestamp,
    txHash: event.transaction.hash,
  });
});

// ------------------------------------------------------------------ payouts

ponder.on('CaissonHook:CreatorFeesClaimed', async ({ event, context }) => {
  if (event.args.creator.toLowerCase() === AFFILIATE) return; // on its way to the creator and the affiliates (OwnerPaid, Claimed)
  const row = await context.db.find(coin, { address: event.args.token });
  await context.db.insert(claim).values({
    id: event.id,
    coin: event.args.token,
    quote: row?.quote ?? NATIVE,
    who: event.args.creator,
    kind: 'CREATOR',
    amount: event.args.amount,
    timestamp: event.block.timestamp,
    txHash: event.transaction.hash,
  });
});

ponder.on('CaissonHook:DividendClaimed', async ({ event, context }) => {
  const row = await context.db.find(coin, { address: event.args.token });
  await context.db.insert(claim).values({
    id: event.id,
    coin: event.args.token,
    quote: row?.quote ?? NATIVE,
    who: event.args.account,
    kind: 'DIVIDEND',
    amount: event.args.amount,
    timestamp: event.block.timestamp,
    txHash: event.transaction.hash,
  });
});

ponder.on('CaissonHook:PlatformFeesClaimed', async ({ event, context }) => {
  await context.db.insert(claim).values({
    id: event.id,
    coin: null,
    quote: lower(event.args.quote),
    who: event.args.treasury,
    kind: 'PLATFORM',
    amount: event.args.amount,
    timestamp: event.block.timestamp,
    txHash: event.transaction.hash,
  });
});

// ------------------------------------------------------------------ balances

ponder.on('CaissonCoin:Transfer', async ({ event, context }) => {
  const { from, to, value } = event.args;
  if (value === ZERO) return;
  const t = event.log.address;
  if (from !== NATIVE) {
    await context.db
      .insert(balance)
      .values({ id: `${t}-${from}`, coin: t, holder: from, amount: -value })
      .onConflictDoUpdate((r) => ({ amount: r.amount - value }));
  }
  if (to !== NATIVE) {
    await context.db
      .insert(balance)
      .values({ id: `${t}-${to}`, coin: t, holder: to, amount: value })
      .onConflictDoUpdate((r) => ({ amount: r.amount + value }));
  }
});

// ------------------------------------------------------------------ terms and settings (public history)

ponder.on('CaissonLauncher:PlatformShareChanged', async ({ event, context }) => {
  const { bps } = event.args;
  await context.db.insert(shareEvent).values({
    id: event.id,
    kind: 'CHANGED',
    bps,
    effectiveAt: null,
    timestamp: event.block.timestamp,
    txHash: event.transaction.hash,
  });
  await patchSetting(context, 'launcher', { platformBps: bps, pendingBps: null, pendingAt: null }, event.block.timestamp);
});

ponder.on('CaissonLauncher:PlatformShareScheduled', async ({ event, context }) => {
  const { bps, effectiveAt } = event.args;
  await context.db.insert(shareEvent).values({
    id: event.id,
    kind: 'SCHEDULED',
    bps,
    effectiveAt: BigInt(effectiveAt),
    timestamp: event.block.timestamp,
    txHash: event.transaction.hash,
  });
  await patchSetting(context, 'launcher', { pendingBps: bps, pendingAt: BigInt(effectiveAt) }, event.block.timestamp);
});

ponder.on('CaissonLauncher:PlatformShareCancelled', async ({ event, context }) => {
  await context.db.insert(shareEvent).values({
    id: event.id,
    kind: 'CANCELLED',
    bps: event.args.bps,
    effectiveAt: null,
    timestamp: event.block.timestamp,
    txHash: event.transaction.hash,
  });
  await patchSetting(context, 'launcher', { pendingBps: null, pendingAt: null }, event.block.timestamp);
});

ponder.on('CaissonLauncher:QuoteSet', async ({ event, context }) => {
  const { quote, enabled, mcapLow, mcapHigh, firstBuyLow, firstBuyHigh } = event.args;
  await patchSetting(
    context,
    lower(quote),
    { enabled, mcapLow, mcapHigh, firstBuyLow, firstBuyHigh },
    event.block.timestamp,
  );
});

ponder.on('CaissonLauncher:TreasurySet', async ({ event, context }) => {
  await patchSetting(context, 'launcher', { treasury: event.args.treasury }, event.block.timestamp);
});

ponder.on('CaissonLauncher:KeeperSet', async ({ event, context }) => {
  await patchSetting(context, 'launcher', { keeper: event.args.keeper }, event.block.timestamp);
});

ponder.on('CaissonLauncher:LaunchesPausedSet', async ({ event, context }) => {
  await patchSetting(context, 'launcher', { paused: event.args.paused }, event.block.timestamp);
});

// ------------------------------------------------------------------ boost

ponder.on('CaissonBoost:Boosted', async ({ event, context }) => {
  const { token, buyer, slot, planId, start, end, price } = event.args;
  await context.db.insert(boost).values({
    id: event.id,
    coin: token,
    buyer,
    slot,
    planId,
    start: BigInt(start),
    end: BigInt(end),
    price,
    timestamp: event.block.timestamp,
    txHash: event.transaction.hash,
  });
  await bumpStats(context, 'all', { boostRevenue: price });
});

ponder.on('CaissonBoost:PlanSet', async ({ event, context }) => {
  const { planId, duration, price } = event.args;
  await context.db
    .insert(boostPlan)
    .values({ id: planId, duration, price })
    .onConflictDoUpdate(() => ({ duration, price }));
});
