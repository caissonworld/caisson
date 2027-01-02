import { Hono } from 'hono';
import { and, asc, count, decodeCheckpoint, desc, eq, gt, gte, ilike, inArray, isNotNull, isNull, lt, lte, notInArray, or, replaceBigInts, sql, type PgColumn } from 'ponder';
import { db, publicClients } from 'ponder:api';
import schema from 'ponder:schema';
import { parseAbi } from 'viem';
import { caissonAffiliateAbi, caissonBoostAbi, caissonDividendTokenAbi, caissonHookAbi } from '../../../shared/abi';
import { BURN, getDeployment, NATIVE, networkName, XLAYER } from '../../../shared/deployments';
import { MEME_QUOTES, STOCK_QUOTES, TOKEN_QUOTES, graduateAt, memeOkb, memePriceRead, quoteDecimals, quoteKind, quoteName, quoteSymbol, stockUsdFromSqrt } from '../../../shared/quotes';

/**
 * Read API for the CAISSON web (bigints as strings). Amounts are raw units of each coin's quote asset
 * (native OKB 18 decimals, USDC 6, stock tokens and meme coins 18); every response also carries USD figures worked out with the
 * live OKB price and, for stock and meme pairs, the live price of that token.
 * Totals are summed in SQL; only the rows a response shows are loaded.
 */

const app = new Hono();
const json = <T>(v: T) => replaceBigInts(v, (x) => x.toString());
const d = getDeployment(networkName());
const client = publicClients.xlayer;

const DAY = 86_400n;
const E18 = 10n ** 18n;
const E9 = 10n ** 9n;
const SUPPLY = 1_000_000_000n * E18;
const USDC = d.usdc.toLowerCase() as Hex;
const POOL_MANAGER = d.poolManager.toLowerCase() as Hex;
/** Contracts that hold coins but are nobody's to sell; not counted as holders. */
const CONTRACTS = [POOL_MANAGER, BURN.toLowerCase(), d.launcher.toLowerCase(), d.hook.toLowerCase(), ...(d.affiliate ? [d.affiliate.toLowerCase()] : [])] as Hex[];
const ADDRESS_RE = /^0x[0-9a-fA-F]{40}$/;

type Hex = `0x${string}`;
type Coin = typeof schema.coin.$inferSelect;
type Trade = typeof schema.trade.$inferSelect;

const v3PoolAbi = parseAbi([
  'function slot0() view returns (uint160 sqrtPriceX96, int24 tick, uint16 observationIndex, uint16 observationCardinality, uint16 observationCardinalityNext, uint8 feeProtocol, bool unlocked)',
]);

// ------------------------------------------------------------------ helpers

/** SUM of a uint256 column as an exact bigint (numeric comes back as text, never as a float). */
const total = (col: PgColumn) => sql<string>`coalesce(sum(${col}), 0)::text`.mapWith(BigInt);
const addr = (s: string | undefined) => (s && ADDRESS_RE.test(s) ? (s.toLowerCase() as Hex) : undefined);
const clampInt = (v: string | undefined, def: number, min: number, max: number) =>
  Math.min(Math.max(Math.floor(Number(v ?? def)) || def, min), max);

/** OKB in USD from the Uniswap v3 USDC/WOKB 0.05% pool (token0 = USDC 6 dec, token1 = WOKB 18 dec), cached 30 s. */
let okbCache = { at: 0, usd: 0 };
async function okbUsd(): Promise<number> {
  if (Date.now() - okbCache.at < 30_000 && okbCache.usd > 0) return okbCache.usd;
  try {
    const [sqrtP] = await client.readContract({ abi: v3PoolAbi, address: XLAYER.okbUsdPool, functionName: 'slot0' });
    // raw price = WOKB wei per USDC unit; 1 OKB = 1e18 / raw USDC units.
    const raw = (Number(sqrtP) / 2 ** 96) ** 2;
    const usd = raw > 0 ? 1e18 / raw / 1e6 : 0;
    if (usd > 0) okbCache = { at: Date.now(), usd };
  } catch {
    // keep the last good value
  }
  await tokenPrices();
  return okbCache.usd;
}

/**
 * Dollars per whole token of a pair: a stock from its Uniswap v3 pool against a stablecoin, a meme coin from its pool
 * against OKB. Refreshed with the OKB price.
 */
const tokenUsd = new Map<string, number>();
let tokenAt = 0;
async function tokenPrices() {
  if (Date.now() - tokenAt < 30_000) return;
  tokenAt = Date.now();
  try {
    const res = (await client.multicall({
      multicallAddress: XLAYER.multicall3,
      allowFailure: true,
      contracts: [...STOCK_QUOTES.map((s) => ({ abi: v3PoolAbi, address: s.pool, functionName: 'slot0' as const })), ...MEME_QUOTES.map(memePriceRead)] as never,
    })) as { status: string; result?: readonly unknown[] }[];
    // a failed read keeps the last good value
    STOCK_QUOTES.forEach((s, i) => {
      const r = res[i];
      const usd = r?.status === 'success' ? stockUsdFromSqrt(s, r.result![0] as bigint) : 0;
      if (usd > 0) tokenUsd.set(s.address, usd);
    });
    MEME_QUOTES.forEach((m, i) => {
      const r = res[STOCK_QUOTES.length + i];
      const usd = r?.status === 'success' ? memeOkb(m, r.result!) * okbCache.usd : 0;
      if (usd > 0) tokenUsd.set(m.address, usd);
    });
  } catch {
    // keep the last good values
  }
}
/** Dollars per whole unit of a quote asset (after okbUsd() has run). */
const quoteUsd = (quote: string, okb: number) => {
  const k = quoteKind(quote);
  return k === 'native' ? okb : k === 'stable' ? 1 : (tokenUsd.get(quote.toLowerCase()) ?? 0);
};

/** USD value of `amount` raw units of `quote`. */
const usdOf = (amount: bigint, quote: string, okb: number) => (Number(amount) / 10 ** quoteDecimals(quote)) * quoteUsd(quote, okb);
/** Market cap in quote units from priceE18 (quote units per whole token x 1e18, supply 1e9 whole tokens). */
const mcapOf = (priceE18: bigint) => priceE18 / E9;

/** Chain time from Ponder's checkpoint (the local fork can be moved forward in tests), else the latest block. */
async function chainNow(): Promise<bigint> {
  try {
    const r = (await (db as unknown as { execute: (q: ReturnType<typeof sql>) => Promise<{ rows: { latest_checkpoint: string }[] }> }).execute(
      sql`SELECT latest_checkpoint FROM _ponder_checkpoint`,
    )) ?? { rows: [] };
    let now = 0n;
    for (const row of r.rows) {
      const ts = decodeCheckpoint(row.latest_checkpoint).blockTimestamp;
      if (ts > now) now = ts;
    }
    if (now > 0n) return now;
  } catch {
    // fall through to the RPC
  }
  return (await client.getBlock()).timestamp;
}

/**
 * Hot read endpoints: identical GETs within 3 s share one response, and identical requests that arrive while it
 * is being built wait for it. The web polls these every few seconds.
 */
const CACHE_MS = 3_000;
const CACHE_MAX = 1_000;
type Cached = { at: number; body: string; type: string };
const cache = new Map<string, Cached>();
const building = new Map<string, Promise<Cached | null>>();
const send = (r: Cached) => new Response(r.body, { headers: { 'Content-Type': r.type } });

app.use('*', async (c, next) => {
  if (c.req.method !== 'GET') return next();
  const key = c.req.url;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < CACHE_MS) return send(hit);
  const pending = building.get(key);
  if (pending) {
    const r = await pending;
    if (r) return send(r);
    return next();
  }
  let done: (r: Cached | null) => void = () => {};
  building.set(key, new Promise((resolve) => (done = resolve)));
  let out: Cached | null = null;
  try {
    await next();
    if (c.res.status === 200) {
      out = { at: Date.now(), body: await c.res.clone().text(), type: c.res.headers.get('Content-Type') ?? 'application/json' };
      if (cache.size >= CACHE_MAX) {
        for (const [k, v] of cache) if (Date.now() - v.at >= CACHE_MS) cache.delete(k);
        for (const k of cache.keys()) {
          if (cache.size < CACHE_MAX) break;
          cache.delete(k);
        }
      }
      cache.set(key, out);
    }
  } finally {
    building.delete(key);
    done(out);
  }
});

/** Holders per coin: wallets with a positive balance, contracts left out. */
async function holderCounts(ids: Hex[]) {
  const b = schema.balance;
  const rows = await db
    .select({ coin: b.coin, n: count() })
    .from(b)
    .where(and(inArray(b.coin, ids), gt(b.amount, 0n), notInArray(b.holder, CONTRACTS)))
    .groupBy(b.coin);
  return new Map(rows.map((r) => [r.coin, r.n]));
}

/** Coins with a boost running right now. */
async function boostedNow(now: bigint) {
  const rows = await db
    .select({ coin: schema.boost.coin, end: schema.boost.end })
    .from(schema.boost)
    .where(and(lte(schema.boost.start, now), gt(schema.boost.end, now)));
  const m = new Map<string, bigint>();
  for (const r of rows) if ((m.get(r.coin) ?? 0n) < r.end) m.set(r.coin, r.end);
  return m;
}

/** Adds spark (24 points), 24 h change/volume, holders, market cap, USD figures, graduation and boost state. */
async function decorate(rows: Coin[]) {
  if (rows.length === 0) return [];
  const [now, okb] = await Promise.all([chainNow(), okbUsd()]);
  const since = now - DAY;
  const ids = rows.map((r) => r.address);
  const tr = schema.trade;
  const recent = await db
    .select()
    .from(tr)
    .where(and(inArray(tr.coin, ids), gt(tr.timestamp, since)))
    .orderBy(asc(tr.timestamp), asc(tr.id));
  const before = await db
    .selectDistinctOn([tr.coin], { coin: tr.coin, priceE18: tr.priceE18 })
    .from(tr)
    .where(and(inArray(tr.coin, ids), lte(tr.timestamp, since)))
    .orderBy(tr.coin, desc(tr.timestamp), desc(tr.id));
  const [holders, boosted] = await Promise.all([holderCounts(ids), boostedNow(now)]);
  const openOf = new Map(before.map((x) => [x.coin, x.priceE18]));
  const tradesOf = new Map<string, Trade[]>();
  for (const x of recent) {
    const list = tradesOf.get(x.coin);
    if (list) list.push(x);
    else tradesOf.set(x.coin, [x]);
  }
  return rows.map((t) => {
    const mine = tradesOf.get(t.address) ?? [];
    const open = openOf.get(t.address) ?? t.startPriceE18;
    const from = t.createdAt > since ? t.createdAt : since;
    const spark: number[] = [];
    let last = Number(open);
    let j = 0;
    for (let s = 1n; s <= 24n; s++) {
      const until = from + ((now - from) * s) / 24n;
      while (j < mine.length && mine[j]!.timestamp <= until) last = Number(mine[j++]!.priceE18);
      spark.push(last / 1e18);
    }
    const mcap = mcapOf(t.priceE18);
    const mark = graduateAt(t.quote) ?? 0n;
    const volume24h = mine.reduce((s, x) => s + x.quoteAmount, 0n);
    const creatorEarned = t.creatorEarned - t.affiliateEarned;
    return {
      ...t,
      creatorEarned, // what stays with the creator
      affiliateBps: t.affiliateOpen ? t.affiliateBps : 0,
      quoteSymbol: quoteSymbol(t.quote),
      quoteName: quoteName(t.quote),
      quoteKind: quoteKind(t.quote),
      quoteDecimals: quoteDecimals(t.quote),
      quoteUsd: quoteUsd(t.quote, okb),
      spark,
      change24h: open > 0n ? (Number(t.priceE18) / Number(open) - 1) * 100 : 0,
      volume24h,
      trades24h: mine.length,
      holders: holders.get(t.address) ?? 0,
      mcap,
      mcapUsd: usdOf(mcap, t.quote, okb),
      priceUsd: usdOf(t.priceE18, t.quote, okb) / 1e18,
      volumeUsd: usdOf(t.volume, t.quote, okb),
      volume24hUsd: usdOf(volume24h, t.quote, okb),
      creatorEarnedUsd: usdOf(creatorEarned, t.quote, okb),
      graduated: t.graduatedAt !== null,
      progress: mark > 0n ? Math.min(100, Number((mcap * 10_000n) / mark) / 100) : 0,
      boostedUntil: boosted.get(t.address) ?? null,
    };
  });
}

/** USD factor per raw quote unit as a SQL numeric, for sorting coins priced in different quotes together. */
function usdFactorSql(col: PgColumn, okb: number) {
  const perUnit = (usd: number) => sql.raw(`'${(usd / 1e18).toExponential(12)}'::numeric`);
  const tokens = TOKEN_QUOTES.map((s) => sql` when ${col} = ${s.address.toLowerCase()} then ${perUnit(tokenUsd.get(s.address.toLowerCase()) ?? 0)}`);
  return sql`(case when ${col} = ${NATIVE} then ${perUnit(okb)}${sql.join(tokens, sql.raw(''))} else ${sql.raw(`'1e-6'::numeric`)} end)`;
}

// ------------------------------------------------------------------ coins

/**
 * GET /coins?sort=new|trending|mcap|volume|ath&filter=all|early|graduated|dividend|boosted|affiliate&quote=okb|usdc|stock|meme
 *           &creator=0x…&q=…&limit=50&offset=0
 * trending = USD volume of the last 24 h. q: part of the name or ticker, or a coin's exact address.
 */
app.get('/coins', async (c) => {
  const t = schema.coin;
  const sort = c.req.query('sort') ?? 'new';
  const filter = c.req.query('filter') ?? 'all';
  const quoteQ = c.req.query('quote');
  const creator = addr(c.req.query('creator'));
  const q = c.req.query('q')?.trim().slice(0, 64);
  const limit = clampInt(c.req.query('limit'), 50, 1, 200);
  const offset = clampInt(c.req.query('offset'), 0, 0, 1_000_000);
  const [now, okb] = await Promise.all([chainNow(), okbUsd()]);
  const like = q ? `%${q.replace(/[\\%_]/g, (m) => `\\${m}`)}%` : '';
  const boosted = filter === 'boosted' ? [...(await boostedNow(now)).keys()] as Hex[] : [];
  const where = and(
    quoteQ === 'okb' ? eq(t.quote, NATIVE) : quoteQ === 'usdc' ? eq(t.quote, USDC) : quoteQ === 'stock' ? inArray(t.quote, STOCK_QUOTES.map((s) => s.address as Hex)) : quoteQ === 'meme' ? inArray(t.quote, MEME_QUOTES.map((m) => m.address as Hex)) : undefined,
    creator ? eq(t.creator, creator) : undefined,
    filter === 'graduated' ? isNotNull(t.graduatedAt) : undefined,
    filter === 'early' ? isNull(t.graduatedAt) : undefined,
    filter === 'dividend' ? eq(t.dividend, true) : undefined,
    filter === 'affiliate' ? eq(t.affiliateOpen, true) : undefined,
    filter === 'boosted' ? (boosted.length ? inArray(t.address, boosted) : sql`false`) : undefined,
    !q ? undefined : ADDRESS_RE.test(q) ? eq(t.address, q.toLowerCase() as Hex) : or(ilike(t.name, like), ilike(t.symbol, like)),
  );
  const factor = usdFactorSql(t.quote, okb);
  let rows: Coin[];
  if (sort === 'trending') {
    const tr = schema.trade;
    const vol24 = sql`coalesce((select sum(${tr.quoteAmount}) from ${tr} where ${tr.coin} = ${t.address} and ${tr.timestamp} > ${now - DAY}), 0)`;
    rows = await db
      .select()
      .from(t)
      .where(where)
      .orderBy(desc(sql`${vol24} * ${factor}`), desc(t.lastTradeAt))
      .limit(limit)
      .offset(offset);
  } else {
    const order =
      sort === 'mcap'
        ? [desc(sql`${t.priceE18} * ${factor}`), desc(t.createdAt)]
        : sort === 'volume'
          ? [desc(sql`${t.volume} * ${factor}`), desc(t.createdAt)]
          : sort === 'ath'
            ? [desc(sql`${t.athPriceE18} * ${factor}`), desc(t.createdAt)]
            : [desc(t.createdAt), desc(t.address)];
    rows = await db.select().from(t).where(where).orderBy(...order).limit(limit).offset(offset);
  }
  return c.json(json(await decorate(rows)));
});

/** What the creator can claim now. While a coin shares with affiliates, the affiliate contract keeps the count. */
const creatorRead = (x: { address: Hex; affiliateOpen: boolean }) =>
  x.affiliateOpen && d.affiliate
    ? ({ abi: caissonAffiliateAbi, address: d.affiliate, functionName: 'ownerBalance', args: [x.address] } as const)
    : ({ abi: caissonHookAbi, address: d.hook, functionName: 'creatorFees', args: [x.address] } as const);

const hookReads = (row: Coin) => {
  const token = row.address;
  return [
    creatorRead(row),
    { abi: caissonHookAbi, address: d.hook, functionName: 'holderReserve', args: [token] },
    { abi: caissonHookAbi, address: d.hook, functionName: 'burnReserve', args: [token] },
  ] as const;
};

/** GET /coins/:address -> coin (decorated) + unclaimed balances read from the chain + boost schedule. */
app.get('/coins/:address', async (c) => {
  const address = addr(c.req.param('address'));
  if (!address) return c.json({ error: 'bad address' }, 400);
  const [row] = await db.select().from(schema.coin).where(eq(schema.coin.address, address)).limit(1);
  if (!row) return c.json({ error: 'not found' }, 404);
  const [coin] = await decorate([row]);
  const reads = await client.multicall({ contracts: hookReads(row), multicallAddress: XLAYER.multicall3, allowFailure: true });
  const val = (i: number) => (reads[i]?.status === 'success' ? (reads[i]!.result as bigint) : null);
  const boosts = await db.select().from(schema.boost).where(eq(schema.boost.coin, address)).orderBy(desc(schema.boost.start)).limit(20);
  return c.json(
    json({
      coin,
      unclaimed: { creatorFees: val(0), holderReserve: val(1), burnReserve: val(2) },
      boosts,
    }),
  );
});

/** GET /coins/:address/trades?limit=50&before=<unix seconds> -> newest first. */
app.get('/coins/:address/trades', async (c) => {
  const address = addr(c.req.param('address'));
  if (!address) return c.json({ error: 'bad address' }, 400);
  const limit = clampInt(c.req.query('limit'), 50, 1, 500);
  const before = c.req.query('before');
  const tr = schema.trade;
  const rows = await db
    .select()
    .from(tr)
    .where(and(eq(tr.coin, address), before && /^\d+$/.test(before) ? lt(tr.timestamp, BigInt(before)) : undefined))
    .orderBy(desc(tr.timestamp), desc(tr.id))
    .limit(limit);
  return c.json(json(rows));
});

const TIMEFRAMES = new Set([60, 300, 900, 3_600, 14_400, 86_400]);

/**
 * GET /coins/:address/candles?tf=60|300|900|3600|14400|86400&n=300 -> OHLCV (priceE18, quote volume), oldest first.
 * Buckets without trades repeat the previous close, starting from the launch price.
 */
app.get('/coins/:address/candles', async (c) => {
  const address = addr(c.req.param('address'));
  if (!address) return c.json({ error: 'bad address' }, 400);
  const tfN = Number(c.req.query('tf') ?? 300);
  if (!TIMEFRAMES.has(tfN)) return c.json({ error: 'bad tf' }, 400);
  const tf = BigInt(tfN);
  const n = BigInt(clampInt(c.req.query('n'), 300, 10, 1_000));
  const [coinRow] = await db.select().from(schema.coin).where(eq(schema.coin.address, address)).limit(1);
  if (!coinRow) return c.json({ error: 'not found' }, 404);
  const now = await chainNow();
  const lastBucket = (now / tf) * tf;
  const created = (coinRow.createdAt / tf) * tf;
  const first = lastBucket - (n - 1n) * tf > created ? lastBucket - (n - 1n) * tf : created;
  const tr = schema.trade;
  const k = sql<string>`(floor(${tr.timestamp} / ${sql.raw(tf.toString())}) * ${sql.raw(tf.toString())})::text`.mapWith(BigInt);
  const rows = await db
    .select({
      t: k,
      open: sql<string>`((array_agg(${tr.priceE18} order by ${tr.timestamp}, ${tr.id}))[1])::text`.mapWith(BigInt),
      close: sql<string>`((array_agg(${tr.priceE18} order by ${tr.timestamp} desc, ${tr.id} desc))[1])::text`.mapWith(BigInt),
      high: sql<string>`max(${tr.priceE18})::text`.mapWith(BigInt),
      low: sql<string>`min(${tr.priceE18})::text`.mapWith(BigInt),
      volume: total(tr.quoteAmount),
      trades: count(),
    })
    .from(tr)
    .where(and(eq(tr.coin, address), gte(tr.timestamp, first)))
    .groupBy(k);
  const [prev] = await db
    .select({ priceE18: tr.priceE18 })
    .from(tr)
    .where(and(eq(tr.coin, address), lt(tr.timestamp, first)))
    .orderBy(desc(tr.timestamp), desc(tr.id))
    .limit(1);
  const by = new Map(rows.map((r) => [r.t, r]));
  const out: { t: number; open: bigint; high: bigint; low: bigint; close: bigint; volume: bigint; trades: number }[] = [];
  let last = prev?.priceE18 ?? coinRow.startPriceE18;
  for (let b = first; b <= lastBucket; b += tf) {
    const r = by.get(b);
    if (r) {
      // Open at the previous close so candles join up (the first trade's own price is the move inside the bucket).
      const open = last;
      out.push({ t: Number(b), open, high: r.high > open ? r.high : open, low: r.low < open ? r.low : open, close: r.close, volume: r.volume, trades: r.trades });
      last = r.close;
    } else {
      out.push({ t: Number(b), open: last, high: last, low: last, close: last, volume: 0n, trades: 0 });
    }
  }
  return c.json(json(out));
});

/** GET /coins/:address/holders -> top 50 holders, share of supply, tags, and (dividend coins) unclaimed dividend. */
app.get('/coins/:address/holders', async (c) => {
  const address = addr(c.req.param('address'));
  if (!address) return c.json({ error: 'bad address' }, 400);
  const [t] = await db.select().from(schema.coin).where(eq(schema.coin.address, address)).limit(1);
  if (!t) return c.json({ error: 'not found' }, 404);
  const rows = await db
    .select()
    .from(schema.balance)
    .where(and(eq(schema.balance.coin, address), gt(schema.balance.amount, 0n)))
    .orderBy(desc(schema.balance.amount))
    .limit(50);
  let owed: (bigint | null)[] = rows.map(() => null);
  if (t.dividend && rows.length) {
    const reads = await client.multicall({
      contracts: rows.map((r) => ({ abi: caissonDividendTokenAbi, address, functionName: 'dividendOf', args: [r.holder] }) as const),
      multicallAddress: XLAYER.multicall3,
      allowFailure: true,
    });
    owed = reads.map((x) => (x.status === 'success' ? (x.result as bigint) : null));
  }
  const tag = (h: string) =>
    h === t.creator.toLowerCase() ? 'creator' : h === BURN.toLowerCase() ? 'burned' : h === POOL_MANAGER ? 'pool' : CONTRACTS.includes(h as Hex) ? 'contract' : undefined;
  return c.json(
    json(
      rows.map((b, i) => ({
        address: b.holder,
        balance: b.amount,
        share: Number((b.amount * 1_000_000n) / SUPPLY) / 10_000,
        tag: tag(b.holder.toLowerCase()),
        dividendOwed: owed[i],
      })),
    ),
  );
});

// ------------------------------------------------------------------ platform-wide

/** GET /trades?limit=30 -> latest trades on every coin, newest first, with the coin's name, ticker and quote. */
app.get('/trades', async (c) => {
  const limit = clampInt(c.req.query('limit'), 30, 1, 100);
  const okb = await okbUsd();
  const rows = await db.select().from(schema.trade).orderBy(desc(schema.trade.timestamp), desc(schema.trade.id)).limit(limit);
  const ids = [...new Set(rows.map((r) => r.coin))];
  const coins = ids.length ? await db.select().from(schema.coin).where(inArray(schema.coin.address, ids)) : [];
  const by = new Map(coins.map((t) => [t.address, t]));
  return c.json(
    json(
      rows.map((r) => {
        const t = by.get(r.coin);
        return {
          ...r,
          quoteUsd: t ? usdOf(r.quoteAmount, t.quote, okb) : 0,
          coinInfo: { address: r.coin, name: t?.name ?? '', symbol: t?.symbol ?? '', metadataUri: t?.metadataUri ?? '', quote: t?.quote ?? NATIVE },
        };
      }),
    ),
  );
});

/** GET /stats -> totals per quote, USD totals, 24 h figures and a 30-day daily series (USD volume, launches). */
app.get('/stats', async (c) => {
  const [now, okb] = await Promise.all([chainNow(), okbUsd()]);
  const rows = await db.select().from(schema.stats);
  const all = rows.find((r) => r.id === 'all');
  const perQuote = rows.filter((r) => r.id !== 'all');
  const usd = (f: 'volume' | 'creatorEarned' | 'holdersEarned' | 'burnEarned' | 'platformEarned' | 'affiliateEarned' | 'taxTotal') =>
    perQuote.reduce((s, r) => s + usdOf(r[f], r.id, okb), 0);
  const tr = schema.trade;
  const co = schema.coin;
  const day = await db
    .select({ quote: co.quote, volume: total(tr.quoteAmount), trades: count() })
    .from(tr)
    .innerJoin(co, eq(co.address, tr.coin))
    .where(gt(tr.timestamp, now - DAY))
    .groupBy(co.quote);
  const start = (now / DAY) * DAY - 29n * DAY;
  const dayK = (col: PgColumn) => sql<number>`floor((${col} - ${sql.raw(start.toString())}) / 86400)`.mapWith(Number);
  const vol = await db
    .select({ k: dayK(tr.timestamp), quote: co.quote, volume: total(tr.quoteAmount) })
    .from(tr)
    .innerJoin(co, eq(co.address, tr.coin))
    .where(gte(tr.timestamp, start))
    .groupBy(dayK(tr.timestamp), co.quote);
  const launches = await db.select({ k: dayK(co.createdAt), n: count() }).from(co).where(gte(co.createdAt, start)).groupBy(dayK(co.createdAt));
  const series = Array.from({ length: 30 }, (_, i) => ({ t: Number(start) + i * 86_400, volumeUsd: 0, launches: 0 }));
  for (const v of vol) if (series[v.k]) series[v.k]!.volumeUsd += usdOf(v.volume, v.quote, okb);
  for (const l of launches) if (series[l.k]) series[l.k]!.launches = l.n;
  const [paid] = await db
    .select({ n: count() })
    .from(schema.balance)
    .where(and(gt(schema.balance.amount, 0n), notInArray(schema.balance.holder, CONTRACTS)));
  return c.json(
    json({
      okbUsd: okb,
      coins: all?.coins ?? 0,
      dividendCoins: all?.dividendCoins ?? 0,
      boostRevenue: all?.boostRevenue ?? 0n,
      boostRevenueUsd: usdOf(all?.boostRevenue ?? 0n, NATIVE, okb),
      perQuote: perQuote.map((r) => ({ ...r, symbol: quoteSymbol(r.id), kind: quoteKind(r.id), decimals: quoteDecimals(r.id), usd: quoteUsd(r.id, okb) })),
      trades: perQuote.reduce((s, r) => s + r.trades, 0),
      holderPositions: paid?.n ?? 0,
      volumeUsd: usd('volume'),
      taxUsd: usd('taxTotal'),
      creatorEarnedUsd: usd('creatorEarned') - usd('affiliateEarned'),
      affiliateEarnedUsd: usd('affiliateEarned'),
      holdersEarnedUsd: usd('holdersEarned'),
      burnEarnedUsd: usd('burnEarned'),
      platformEarnedUsd: usd('platformEarned'),
      volume24hUsd: day.reduce((s, r) => s + usdOf(r.volume, r.quote, okb), 0),
      trades24h: day.reduce((s, r) => s + r.trades, 0),
      series,
    }),
  );
});

/**
 * GET /terms -> what a launch right now locks in, any scheduled change, the public history of the platform
 * share, the quote settings and the fixed limits written in the contracts.
 */
app.get('/terms', async (c) => {
  const [now, okb] = await Promise.all([chainNow(), okbUsd()]);
  const settings = await db.select().from(schema.setting);
  const l = settings.find((s) => s.id === 'launcher');
  const pendingDue = l?.pendingAt != null && l.pendingAt <= now;
  const history = await db.select().from(schema.shareEvent).orderBy(desc(schema.shareEvent.timestamp), desc(schema.shareEvent.id)).limit(200);
  return c.json(
    json({
      now,
      platformShareBps: pendingDue ? l!.pendingBps : (l?.platformBps ?? 0),
      scheduled: !pendingDue && l?.pendingAt != null ? { bps: l.pendingBps, effectiveAt: l.pendingAt } : null,
      paused: l?.paused ?? false,
      treasury: l?.treasury ?? null,
      keeper: l?.keeper ?? null,
      quotes: settings
        .filter((s) => s.id !== 'launcher')
        .map((s) => ({ ...s, quote: s.id, symbol: quoteSymbol(s.id), name: quoteName(s.id), kind: quoteKind(s.id), decimals: quoteDecimals(s.id), usd: quoteUsd(s.id, okb) })),
      limits: { maxPlatformBps: 2_000, increaseDelaySeconds: 172_800, taxBps: [100, 200, 300, 400, 500], snipeWindowSeconds: 120, snipeMaxShare: 1 },
      history,
      contracts: { launcher: d.launcher, hook: d.hook, boost: d.boost, poolManager: d.poolManager, affiliate: d.affiliate ?? null },
    }),
  );
});

/** GET /boosts -> running and queued boosts (with coin info), the plans and the next free slot (from the chain). */
app.get('/boosts', async (c) => {
  const now = await chainNow();
  const b = schema.boost;
  const rows = await db.select().from(b).where(gt(b.end, now)).orderBy(asc(b.start), asc(b.slot));
  const ids = [...new Set(rows.map((r) => r.coin))];
  const coins = ids.length ? await decorate(await db.select().from(schema.coin).where(inArray(schema.coin.address, ids))) : [];
  const by = new Map(coins.map((x) => [x.address, x]));
  const plans = await db.select().from(schema.boostPlan).orderBy(asc(schema.boostPlan.id));
  let next: { slot: number; start: bigint } | null = null;
  try {
    const [slot, start] = await client.readContract({ abi: caissonBoostAbi, address: d.boost, functionName: 'nextSlot' });
    next = { slot, start: BigInt(start) };
  } catch {
    // leave null
  }
  return c.json(
    json({
      now,
      active: rows.filter((r) => r.start <= now).map((r) => ({ ...r, coinInfo: by.get(r.coin) ?? null })),
      queued: rows.filter((r) => r.start > now).map((r) => ({ ...r, coinInfo: by.get(r.coin) ?? null })),
      plans,
      next,
    }),
  );
});

/** One wallet on a board: what it is ranked by (USD), how many trades, and its coins with the biggest first. */
type Standing = { address: string; usd: number; trades: number; coins: Map<string, number> };
type Boards = Record<'creators' | 'traders' | 'affiliates', Standing[]>;

/** Everybody's standing between two moments, sorted. Creators by tax kept, traders by volume, affiliates by link earnings. */
async function standings(from: bigint, to: bigint, okb: number): Promise<Boards> {
  const tr = schema.trade, co = schema.coin, rt = schema.referralTrade;
  const inTr = and(gt(tr.timestamp, from), lte(tr.timestamp, to)), inRt = and(gt(rt.timestamp, from), lte(rt.timestamp, to));
  const [trades, taxes, shares] = await Promise.all([
    db.select({ who: tr.trader, coin: tr.coin, amount: total(tr.quoteAmount), n: count() }).from(tr).where(and(inTr, eq(tr.firstBuy, false))).groupBy(tr.trader, tr.coin),
    db.select({ coin: tr.coin, tax: total(tr.tax) }).from(tr).where(inTr).groupBy(tr.coin),
    db.select({ who: rt.affiliate, coin: rt.coin, amount: total(rt.amount), n: count() }).from(rt).where(inRt).groupBy(rt.affiliate, rt.coin),
  ]);
  const ids = [...new Set([...trades, ...taxes, ...shares].map((x) => x.coin))];
  const by = new Map((ids.length ? await db.select().from(co).where(inArray(co.address, ids)) : []).map((x) => [x.address, x]));
  const board = (rows: { who: string; coin: Hex; amount: bigint; n: number }[]) => {
    const m = new Map<string, Standing>();
    for (const r of rows) {
      const x = by.get(r.coin);
      const usd = x ? usdOf(r.amount, x.quote, okb) : 0;
      if (usd <= 0) continue;
      const e = m.get(r.who) ?? { address: r.who, usd: 0, trades: 0, coins: new Map<string, number>() };
      e.usd += usd;
      e.trades += r.n;
      e.coins.set(r.coin, (e.coins.get(r.coin) ?? 0) + usd);
      m.set(r.who, e);
    }
    return [...m.values()].sort((a, b) => b.usd - a.usd || (a.address < b.address ? -1 : 1));
  };
  // Creator part of each coin's tax in the window: the coin's own split (platform off the top, holders and burn
  // next) minus what affiliates got of it; per-trade rounding is ignored here.
  const given = new Map<string, bigint>();
  for (const x of shares) given.set(x.coin, (given.get(x.coin) ?? 0n) + x.amount);
  const kept = taxes.flatMap((p) => {
    const x = by.get(p.coin);
    if (!x) return [];
    const part = Number(p.tax) * (1 - x.platformBps / 10_000) * (1 - (x.holderBps + x.burnBps) / 10_000) - Number(given.get(p.coin) ?? 0n);
    return [{ who: x.creator, coin: p.coin, amount: BigInt(Math.max(0, Math.floor(part))), n: 0 }];
  });
  return { creators: board(kept), traders: board(trades), affiliates: board(shares) };
}

/** Both windows of one leaderboard, shared by everyone who looks within 10 seconds. */
const boardCache = new Map<number, { at: number; data: Promise<unknown> }>();
async function leaderboard(days: number) {
  const [now, okb] = await Promise.all([chainNow(), okbUsd()]);
  const since = now - BigInt(days) * DAY;
  const [cur, prev] = [await standings(since, now, okb), await standings(since - BigInt(days) * DAY, since, okb)];
  const rt = schema.referralTrade;
  const brought = new Map(
    (await db.select({ who: rt.affiliate, n: sql<number>`count(distinct ${rt.trader})::int` }).from(rt).where(and(gt(rt.timestamp, since), lte(rt.timestamp, now))).groupBy(rt.affiliate)).map((x) => [x.who as string, x.n]),
  );
  const shown = { creators: cur.creators.slice(0, 100), traders: cur.traders.slice(0, 100), affiliates: cur.affiliates.slice(0, 100) };
  const top = (s: Standing) => [...s.coins].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([coin]) => coin as Hex);
  const ids = [...new Set(Object.values(shown).flat().flatMap(top))];
  const co = schema.coin;
  const info = new Map((ids.length ? await db.select({ address: co.address, name: co.name, symbol: co.symbol, metadataUri: co.metadataUri }).from(co).where(inArray(co.address, ids)) : []).map((x) => [x.address, x]));
  /** Places won (+) or lost (-) since the window before; null = was not on that board. */
  const rows = (k: keyof Boards) => {
    const was = new Map(prev[k].map((x, i) => [x.address, i]));
    return shown[k].map((x, i) => ({
      address: x.address, usd: x.usd, trades: x.trades, coins: x.coins.size,
      move: was.has(x.address) ? was.get(x.address)! - i : null,
      top: top(x).flatMap((coin) => (info.has(coin) ? [{ coin, coinInfo: info.get(coin)! }] : [])),
    }));
  };
  const sum = (k: keyof Boards) => ({ people: cur[k].length, usd: cur[k].reduce((s, x) => s + x.usd, 0), before: prev[k].length });
  return {
    since,
    creators: rows('creators').map((x) => ({ ...x, earnedUsd: x.usd })),
    traders: rows('traders').map((x) => ({ ...x, volumeUsd: x.usd })),
    affiliates: rows('affiliates').map((x) => ({ ...x, earnedUsd: x.usd, traders: brought.get(x.address) ?? 0 })),
    totals: { creators: sum('creators'), traders: sum('traders'), affiliates: sum('affiliates') },
  };
}

/**
 * GET /leaderboard?days=7 -> creators by creator tax kept, traders by volume and affiliates by what their links
 * earned, all in USD, with the places won or lost since the window before. Ranks only; no prizes are promised.
 */
app.get('/leaderboard', async (c) => {
  const days = clampInt(c.req.query('days'), 7, 1, 90);
  let hit = boardCache.get(days);
  if (!hit || Date.now() - hit.at > 10_000) {
    hit = { at: Date.now(), data: leaderboard(days) };
    hit.data.catch(() => boardCache.delete(days));
    boardCache.set(days, hit);
  }
  return c.json(json(await hit.data));
});

// ------------------------------------------------------------------ wallets

/**
 * GET /portfolio/:wallet -> coins held (value in quote and USD, unclaimed dividend read from the chain),
 * the wallet's last 100 trades and its claims.
 */
app.get('/portfolio/:wallet', async (c) => {
  const wallet = addr(c.req.param('wallet'));
  if (!wallet) return c.json({ error: 'bad address' }, 400);
  const okb = await okbUsd();
  const held = await db
    .select()
    .from(schema.balance)
    .where(and(eq(schema.balance.holder, wallet), gt(schema.balance.amount, 0n)));
  const coins = held.length ? await decorate(await db.select().from(schema.coin).where(inArray(schema.coin.address, held.map((h) => h.coin)))) : [];
  const by = new Map(coins.map((x) => [x.address, x]));
  const divCoins = coins.filter((x) => x.dividend);
  const reads = divCoins.length
    ? await client.multicall({
        contracts: divCoins.map((x) => ({ abi: caissonDividendTokenAbi, address: x.address, functionName: 'dividendOf', args: [wallet] }) as const),
        multicallAddress: XLAYER.multicall3,
        allowFailure: true,
      })
    : [];
  const owed = new Map(divCoins.map((x, i) => [x.address, reads[i]?.status === 'success' ? (reads[i]!.result as bigint) : null]));
  const positions = held
    .map((h) => {
      const x = by.get(h.coin);
      if (!x) return null;
      const value = (h.amount * x.priceE18) / E18 / E18;
      const div = owed.get(h.coin) ?? null;
      return {
        coin: x,
        balance: h.amount,
        value,
        valueUsd: usdOf(value, x.quote, okb),
        dividendOwed: div,
        dividendOwedUsd: div === null ? null : usdOf(div, x.quote, okb),
      };
    })
    .filter((p) => p !== null)
    .sort((a, b) => b.valueUsd - a.valueUsd);
  const trades = await db.select().from(schema.trade).where(eq(schema.trade.trader, wallet)).orderBy(desc(schema.trade.timestamp)).limit(100);
  const claims = await db.select().from(schema.claim).where(eq(schema.claim.who, wallet)).orderBy(desc(schema.claim.timestamp)).limit(100);
  return c.json(
    json({
      okbUsd: okb,
      totalUsd: positions.reduce((s, p) => s + p.valueUsd, 0),
      dividendsUsd: positions.reduce((s, p) => s + (p.dividendOwedUsd ?? 0), 0),
      positions,
      trades,
      claims,
    }),
  );
});

/** GET /creator/:wallet -> coins the wallet created (decorated), unclaimed creator tax per coin (chain), payouts. */
app.get('/creator/:wallet', async (c) => {
  const wallet = addr(c.req.param('wallet'));
  if (!wallet) return c.json({ error: 'bad address' }, 400);
  const okb = await okbUsd();
  const mine = await decorate(await db.select().from(schema.coin).where(eq(schema.coin.creator, wallet)).orderBy(desc(schema.coin.createdAt)));
  const reads = mine.length
    ? await client.multicall({
        contracts: mine.map(creatorRead),
        multicallAddress: XLAYER.multicall3,
        allowFailure: true,
      })
    : [];
  const coins = mine.map((x, i) => {
    const unclaimed = reads[i]?.status === 'success' ? (reads[i]!.result as bigint) : null;
    return { ...x, unclaimed, unclaimedUsd: unclaimed === null ? null : usdOf(unclaimed, x.quote, okb) };
  });
  const claims = await db
    .select()
    .from(schema.claim)
    .where(and(eq(schema.claim.who, wallet), eq(schema.claim.kind, 'CREATOR')))
    .orderBy(desc(schema.claim.timestamp))
    .limit(100);
  return c.json(
    json({
      okbUsd: okb,
      coins,
      earnedUsd: coins.reduce((s, x) => s + x.creatorEarnedUsd, 0),
      unclaimedUsd: coins.reduce((s, x) => s + (x.unclaimedUsd ?? 0), 0),
      claims,
    }),
  );
});

/**
 * GET /affiliate/:wallet -> what the wallet earned by bringing traders: per coin (earned, still to claim, traders,
 * trades), the last 50 trades that paid it, and its payouts.
 */
app.get('/affiliate/:wallet', async (c) => {
  const wallet = addr(c.req.param('wallet'));
  if (!wallet) return c.json({ error: 'bad address' }, 400);
  const okb = await okbUsd();
  const rt = schema.referralTrade;
  const rf = schema.referral;
  const [earned, brought, trades, claims] = await Promise.all([
    db.select({ coin: rt.coin, earned: total(rt.amount), trades: count() }).from(rt).where(eq(rt.affiliate, wallet)).groupBy(rt.coin),
    db.select({ coin: rf.coin, traders: count() }).from(rf).where(eq(rf.affiliate, wallet)).groupBy(rf.coin),
    db.select().from(rt).where(eq(rt.affiliate, wallet)).orderBy(desc(rt.timestamp), desc(rt.id)).limit(50),
    db.select().from(schema.claim).where(and(eq(schema.claim.who, wallet), eq(schema.claim.kind, 'AFFILIATE'))).orderBy(desc(schema.claim.timestamp)).limit(50),
  ]);
  const ids = [...new Set([...earned, ...brought].map((x) => x.coin))];
  const coins = ids.length ? await decorate(await db.select().from(schema.coin).where(inArray(schema.coin.address, ids))) : [];
  const reads = coins.length && d.affiliate
    ? await client.multicall({
        contracts: coins.map((x) => ({ abi: caissonAffiliateAbi, address: d.affiliate!, functionName: 'earned', args: [x.address, wallet] }) as const),
        multicallAddress: XLAYER.multicall3,
        allowFailure: true,
      })
    : [];
  const rows = coins
    .map((x, i) => {
      const e = earned.find((r) => r.coin === x.address);
      const unclaimed = reads[i]?.status === 'success' ? (reads[i]!.result as bigint) : null;
      const all = e?.earned ?? 0n;
      return {
        coin: x,
        earned: all,
        earnedUsd: usdOf(all, x.quote, okb),
        unclaimed,
        unclaimedUsd: unclaimed === null ? null : usdOf(unclaimed, x.quote, okb),
        trades: e?.trades ?? 0,
        traders: brought.find((r) => r.coin === x.address)?.traders ?? 0,
      };
    })
    .sort((a, b) => b.earnedUsd - a.earnedUsd);
  return c.json(
    json({
      okbUsd: okb,
      earnedUsd: rows.reduce((s, r) => s + r.earnedUsd, 0),
      unclaimedUsd: rows.reduce((s, r) => s + (r.unclaimedUsd ?? 0), 0),
      traders: rows.reduce((s, r) => s + r.traders, 0),
      rows,
      trades,
      claims,
    }),
  );
});

/** GET /price/okb -> { usd } */
app.get('/price/okb', async (c) => c.json({ usd: await okbUsd() }));

/** GET /info -> indexed chain time and network (Ponder reserves /health, /ready, /status, /metrics). */
app.get('/info', async (c) => c.json(json({ ok: true, chainNow: await chainNow(), network: networkName() })));

export default app;
