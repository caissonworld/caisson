import type { Hono } from 'hono';
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createPublicClient, defineChain, getAddress, isAddress, parseAbi, parseAbiItem, type Hex, type PublicClient } from 'viem';
import { caissonLauncherAbi } from '../../shared/abi';
import { NATIVE, PUBLIC_RPCS, rpcsFor, XLAYER, type Deployment } from '../../shared/deployments';
import { gt } from './gt';
import { transportOver } from './rpc';
import { sparkHistory } from './sparks';

/**
 * Every token traded on Uniswap on X Layer, for /app/trade.
 *
 *   GET /market/tokens            the list (refreshed every few minutes, prices live)
 *   GET /market/sparks            the last 24 hours of every token as a short line of prices (sparks.ts)
 *   GET /market/token/:address    one token and the pools it can be traded in (read from the chain)
 *   GET /market/candles/:address  ?tf=60|300|900|3600|14400|86400
 *   GET /market/trades/:address   latest trades, newest first
 *   GET /market/search?q=         by name or ticker (an address works too)
 *   GET /market/logo/:address     the token's logo as listed on CoinGecko (cached on disk)
 *
 * Two sources: GeckoTerminal for what exists and for history (about 10 calls a minute, see gt.ts), and the chain for
 * everything live: one eth_getLogs every few seconds returns all Uniswap v2, v3 and v4 swaps on X Layer.
 * Market data always comes from mainnet, also when the app itself runs against the local fork.
 */

const MARKET_RPCS = process.env.CAISSON_MARKET_RPC ? process.env.CAISSON_MARKET_RPC.split(',').map((s) => s.trim()).filter(Boolean) : process.env.CAISSON_NETWORK === 'xlayer' ? rpcsFor('xlayer') : PUBLIC_RPCS;
const V2_FACTORY = '0xDf38F24fE153761634Be942F9d859f3DBA857E95' as Hex;
const V3_FACTORY = '0x4B2ab38DBF28D31D467aA8993f6c2585981D6804' as Hex;
const POSITION_MANAGER = '0xcF1EAFC6928dC385A342E7C6491d371d2871458b' as Hex;

type Quote = { symbol: string; decimals: number; stable: boolean };
/** What the ticket can pay with or route through. Only pools against one of these can be traded in the app. */
const QUOTES: Record<string, Quote> = {
  [NATIVE]: { symbol: 'OKB', decimals: 18, stable: false },
  [XLAYER.wokb.toLowerCase()]: { symbol: 'OKB', decimals: 18, stable: false },
  [XLAYER.usdc.toLowerCase()]: { symbol: 'USDC', decimals: 6, stable: true },
  '0x779ded0c9e1022225f8e0630b35a9b54be713736': { symbol: 'USD₮0', decimals: 6, stable: true },
  '0x4ae46a509f6b1d9056937ba4500cb143933d2dc8': { symbol: 'USDG', decimals: 6, stable: true },
};
const WOKB = XLAYER.wokb.toLowerCase();
const MAJOR_IDS = new Set(['wrapped-okb', 'okx-wrapped-btc', 'okx-wrapped-eth', 'okx-wrapped-sol', 'okx-wrapped-staked-eth', 'usd-coin', 'usdt0', 'global-dollar', 'ethena-usde', 'paxgy', 'polygon-hermez-bridged-usdt-x-layer']);

export type MarketPool = { v: 2 | 3 | 4; address: string; t0: Hex; t1: Hex; fee: number; tickSpacing: number; hooks: Hex; reserveUsd: number };
export type Kind = 'major' | 'stock' | 'meme';
export type Row = {
  address: string;
  symbol: string;
  name: string;
  logo: boolean;
  /** Listed on CoinGecko: the only sign we use to tell a well-known asset from a token that copies its name. */
  listed: boolean;
  kind: Kind;
  decimals: number;
  priceUsd: number;
  change1h: number | null;
  change24h: number | null;
  volume24hUsd: number;
  liquidityUsd: number;
  fdvUsd: number | null;
  mcapUsd: number | null;
  buys24h: number;
  sells24h: number;
  traders24h: number;
  createdAt: number;
  /** Main pool: where the chart, the trades and the live price come from. */
  pool: string;
  dex: string;
  quote: string;
};
type Bar = [t: number, o: number, h: number, l: number, c: number, v: number, n: number];
type History = { at: number; bars: Bar[]; used: number; job: Promise<void> | null };
type Trade = { id: string; tx: string; at: number; buy: boolean; usd: number; amount: number; priceUsd: number; trader: string | null };

const num = (v: unknown) => (v === null || v === undefined || v === '' || !Number.isFinite(Number(v)) ? null : Number(v));
const idAddr = (id: unknown) => String(id ?? '').replace(/^x-layer_/, '').toLowerCase();
const POOL_RE = /^0x([0-9a-f]{40}|[0-9a-f]{64})$/;
const clean = (s: unknown, max: number) => String(s ?? '').replace(/[\u0000-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2066-\u2069]/g, '').trim().slice(0, max);

const erc20 = parseAbi(['function balanceOf(address) view returns (uint256)', 'function name() view returns (string)', 'function symbol() view returns (string)', 'function decimals() view returns (uint8)', 'function totalSupply() view returns (uint256)']);
const v2FactoryAbi = parseAbi(['function getPair(address,address) view returns (address)']);
const v3FactoryAbi = parseAbi(['function getPool(address,address,uint24) view returns (address)']);
const poolAbi = parseAbi(['function token0() view returns (address)', 'function token1() view returns (address)', 'function fee() view returns (uint24)', 'function factory() view returns (address)', 'function getReserves() view returns (uint112,uint112,uint32)', 'function slot0() view returns (uint160,int24,uint16,uint16,uint16,uint8,bool)']);
const posmAbi = parseAbi(['function poolKeys(bytes25) view returns (address,address,uint24,int24,address)']);
const initEvent = parseAbiItem('event Initialize(bytes32 indexed id, address indexed currency0, address indexed currency1, uint24 fee, int24 tickSpacing, address hooks, uint160 sqrtPriceX96, int24 tick)');

const SWAP_V2 = '0xd78ad95fa46c994b6551d0da85fc275fe613ce37657fb8d5e3d130840159d822';
const SWAP_V3 = '0xc42079f94a6350d7e6235f29174924f928cc2ac818eb64fed8004e115fbcca67';
const SWAP_V4 = '0x40e9cecb9f5f1f1c5b9c97dec2917b7ee92e57ba5563708daca94dd84ad7112f';

/** Three histories are fetched per pool; the other timeframes are folded from them. */
const BASE_TFS = ['60', '300', '3600'] as const;
const HISTORY: Record<(typeof BASE_TFS)[number], string> = { '60': 'minute?aggregate=1', '300': 'minute?aggregate=5', '3600': 'hour?aggregate=1' };
const TFS: Record<string, (typeof BASE_TFS)[number]> = { '60': '60', '300': '300', '900': '300', '3600': '3600', '14400': '3600', '86400': '3600' };
const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

type Ctx = {
  app: Hono;
  /** Client of the network the app trades on (the fork while testing): only used to ask "is this a CAISSON coin?". */
  client: PublicClient;
  d: Deployment;
  DATA: string;
  writeAtomic: (path: string, body: Buffer | string) => void;
  limited: (ip: string, bucket: string, max: number, windowMs: number) => boolean;
  ipOf: (c: { req: { header: (n: string) => string | undefined } }) => string;
};

export function marketRoutes({ app, client, d, DATA, writeAtomic, limited, ipOf }: Ctx) {
  const chain = defineChain({ id: XLAYER.chainId, name: 'X Layer', nativeCurrency: { name: 'OKB', symbol: 'OKB', decimals: 18 }, rpcUrls: { default: { http: MARKET_RPCS } }, contracts: { multicall3: { address: XLAYER.multicall3 } } });
  // reads made at the same moment travel as one Multicall3 call
  const pub = createPublicClient({ chain, transport: transportOver(MARKET_RPCS, true), batch: { multicall: { wait: 12 } } }) as PublicClient;
  const LOGOS = join(DATA, 'logos');
  mkdirSync(LOGOS, { recursive: true });
  const SNAPSHOT = join(DATA, 'market.json');

  const rows = new Map<string, Row>(); // token -> row
  const seen = new Map<string, number>(); // token -> last time a source listed it
  /** Every pool a token was listed with. A row adds them up: one GeckoTerminal page only shows some of them. */
  const cands = new Map<string, Map<string, { row: Row; at: number }>>();
  const logoUrl = new Map<string, string>();
  const poolsOf = new Map<string, Set<string>>(); // token -> known pool ids
  const poolInfo = new Map<string, { dex: string; reserveUsd: number; createdAt: number }>();
  const logoAsked = new Map<string, number>(); // token -> last time its info page was read for a logo
  let okbUsd = 0;
  let listAt = 0;

  // ---------------------------------------------------------------- pools, read from the chain once and kept

  const keys = new Map<string, MarketPool | null>();
  const KEYS = join(DATA, 'pools.json');
  try {
    for (const p of JSON.parse(readFileSync(KEYS, 'utf8')) as MarketPool[]) keys.set(p.address, p);
  } catch {
    /* first run */
  }
  let keysDirty = false;
  const saveKeys = () => {
    if (!keysDirty) return;
    keysDirty = false;
    writeAtomic(KEYS, JSON.stringify([...keys.values()].filter(Boolean)));
  };

  /** v4 pools opened without the PositionManager: their key is only in the Initialize event, close to `createdAt`. */
  async function v4FromLogs(id: Hex, createdAt: number): Promise<MarketPool | null> {
    if (!createdAt) return null;
    const head = await pub.getBlock();
    let guess = head.number - BigInt(Math.max(0, Number(head.timestamp) - createdAt));
    for (let i = 0; i < 6 && guess > 0n; i++) {
      const b = await pub.getBlock({ blockNumber: guess });
      const off = Number(b.timestamp) - createdAt;
      if (Math.abs(off) <= 5) break;
      guess -= BigInt(off);
      if (guess > head.number) guess = head.number;
    }
    for (const shift of [0n, -99n, 99n]) {
      const from = guess + shift - 49n;
      const logs = await pub.getLogs({ address: XLAYER.poolManager as Hex, event: initEvent, args: { id }, fromBlock: from > 0n ? from : 0n, toBlock: from + 99n > head.number ? head.number : from + 99n });
      const a = logs[0]?.args;
      if (a) return { v: 4, address: id, t0: a.currency0!, t1: a.currency1!, fee: a.fee!, tickSpacing: a.tickSpacing!, hooks: a.hooks!, reserveUsd: 0 };
    }
    return null;
  }

  async function poolKey(address: string): Promise<MarketPool | null> {
    const hit = keys.get(address);
    if (hit !== undefined) return hit;
    let p: MarketPool | null = null;
    try {
      if (address.length === 66) {
        const [t0, t1, fee, tickSpacing, hooks] = await pub.readContract({ abi: posmAbi, address: POSITION_MANAGER, functionName: 'poolKeys', args: [address.slice(0, 52) as Hex] });
        p = tickSpacing !== 0 ? { v: 4, address, t0, t1, fee, tickSpacing, hooks, reserveUsd: 0 } : await v4FromLogs(address as Hex, poolInfo.get(address)?.createdAt ?? 0);
      } else {
        const at = { abi: poolAbi, address: address as Hex } as const;
        const [t0, t1, factory] = await Promise.all([pub.readContract({ ...at, functionName: 'token0' }), pub.readContract({ ...at, functionName: 'token1' }), pub.readContract({ ...at, functionName: 'factory' })]);
        // the router derives pool addresses from the official factories, so only their pools can be traded
        if (factory.toLowerCase() === V2_FACTORY.toLowerCase()) p = { v: 2, address, t0, t1, fee: 3000, tickSpacing: 0, hooks: NATIVE, reserveUsd: 0 };
        else if (factory.toLowerCase() === V3_FACTORY.toLowerCase()) p = { v: 3, address, t0, t1, fee: await pub.readContract({ ...at, functionName: 'fee' }), tickSpacing: 0, hooks: NATIVE, reserveUsd: 0 };
      }
    } catch {
      return null; // not cached: the RPC may just be busy
    }
    keys.set(address, p);
    keysDirty = true;
    return p;
  }

  /** v2 and v3 pools of any token against the known quote currencies, asked from the official factories. */
  const discovered = new Map<string, number>();
  async function discover(token: string) {
    if (Date.now() - (discovered.get(token) ?? 0) < 600_000) return;
    const quotes = Object.keys(QUOTES).filter((q) => q !== NATIVE && q !== token) as Hex[];
    const FEES = [0, 100, 500, 3000, 10_000]; // 0 = the v2 pair
    try {
      const found = (await Promise.all(quotes.flatMap((q) => FEES.map(async (fee) => {
        const pool = fee === 0
          ? await pub.readContract({ abi: v2FactoryAbi, address: V2_FACTORY, functionName: 'getPair', args: [token as Hex, q] })
          : await pub.readContract({ abi: v3FactoryAbi, address: V3_FACTORY, functionName: 'getPool', args: [token as Hex, q, fee] });
        if (pool === NATIVE) return null;
        const held = await pub.readContract({ abi: erc20, address: q, functionName: 'balanceOf', args: [pool] });
        const Q = QUOTES[q]!;
        return { pool: pool.toLowerCase(), v: fee === 0 ? 2 : 3, usd: (2 * Number(held)) / 10 ** Q.decimals * (Q.stable ? 1 : okbUsd) };
      })))).filter((x) => x !== null);
      for (const f of found) {
        if (f.usd < 20 && found.length > 1) continue; // empty pools
        link(token, f.pool);
        const old = poolInfo.get(f.pool);
        poolInfo.set(f.pool, { dex: old?.dex || `uniswap-v${f.v}-x-layer`, reserveUsd: f.usd, createdAt: old?.createdAt ?? 0 });
      }
      discovered.set(token, Date.now());
    } catch {
      /* try again next time */
    }
  }
  const link = (token: string, pool: string) => {
    let s = poolsOf.get(token);
    if (!s) poolsOf.set(token, (s = new Set()));
    s.add(pool);
  };

  // ---------------------------------------------------------------- the list

  type GtPool = { attributes: Record<string, unknown>; relationships: Record<string, { data?: { id?: string } }> };
  type GtToken = { id: string; attributes: Record<string, unknown> };

  function take(j: unknown) {
    const { data, included } = (j ?? {}) as { data?: GtPool[]; included?: GtToken[] };
    if (!Array.isArray(data)) return;
    const toks = new Map((included ?? []).map((t) => [idAddr(t.id), t.attributes]));
    const touched = new Set<string>();
    for (const p of data) {
      const a = p.attributes ?? {};
      const pool = String(a.address ?? '').toLowerCase();
      const dex = String(p.relationships?.dex?.data?.id ?? '');
      if (!POOL_RE.test(pool)) continue;
      const createdAt = Math.floor(Date.parse(String(a.pool_created_at ?? '')) / 1000) || 0;
      const reserve = num(a.reserve_in_usd) ?? 0;
      poolInfo.set(pool, { dex, reserveUsd: reserve, createdAt });
      const ids = [idAddr(p.relationships?.base_token?.data?.id), idAddr(p.relationships?.quote_token?.data?.id)];
      for (const side of [0, 1] as const) {
        let token = ids[side]!;
        if (token === NATIVE) token = WOKB; // OKB and WOKB are one market
        const other = ids[1 - side]!;
        const t = toks.get(token) ?? (token === WOKB ? { symbol: 'WOKB', name: 'Wrapped OKB', decimals: 18, coingecko_coin_id: 'wrapped-okb' } : null);
        if (!t || !isAddress(token, { strict: false })) continue;
        if (!QUOTES[other] && !QUOTES[token]) continue;
        link(token, pool);
        // the quote side of a meme pool is not a market of its own: USDC only counts in USDC pools against OKB or a stable
        if (side === 1 && QUOTES[token] && !QUOTES[other]) continue;
        const id = t.coingecko_coin_id ? String(t.coingecko_coin_id) : '';
        const ch = (a.price_change_percentage ?? {}) as Record<string, unknown>;
        const tx = ((a.transactions ?? {}) as Record<string, Record<string, number>>).h24 ?? {};
        const vol = num((a.volume_usd as Record<string, unknown> | undefined)?.h24) ?? 0;
        const isStable = QUOTES[token]?.stable;
        const flip = (v: number | null) => (v === null || side === 0 ? v : isStable ? 0 : ((1 / (1 + v / 100)) - 1) * 100);
        const row: Row = {
          address: token,
          symbol: token === WOKB ? 'OKB' : clean(t.symbol, 24),
          name: token === WOKB ? 'OKB' : /^0x[0-9a-f]{40}$/i.test(String(t.name)) ? clean(t.symbol, 24) : clean(t.name, 60),
          logo: !!t.image_url || logoUrl.has(token) || token === WOKB,
          listed: !!id,
          kind: id && MAJOR_IDS.has(id) ? 'major' : id.endsWith('-xstock') ? 'stock' : 'meme',
          decimals: num(t.decimals) ?? 18,
          priceUsd: num(side === 0 ? a.base_token_price_usd : a.quote_token_price_usd) ?? 0,
          change1h: flip(num(ch.h1)),
          change24h: flip(num(ch.h24)),
          volume24hUsd: vol,
          liquidityUsd: reserve,
          fdvUsd: side === 0 ? num(a.fdv_usd) : null,
          mcapUsd: side === 0 ? num(a.market_cap_usd) : null,
          buys24h: Number((side === 0 ? tx.buys : tx.sells) ?? 0),
          sells24h: Number((side === 0 ? tx.sells : tx.buys) ?? 0),
          traders24h: Number(tx.unique_traders ?? 0),
          createdAt,
          pool,
          dex,
          quote: QUOTES[other]?.symbol ?? '',
        };
        if (t.image_url) logoUrl.set(token, String(t.image_url));
        let c = cands.get(token);
        if (!c) cands.set(token, (c = new Map()));
        c.set(pool, { row, at: Date.now() });
        touched.add(token);
      }
    }
    for (const token of touched) {
      const c = cands.get(token)!;
      for (const [k, x] of c) if (c.size > 1 && Date.now() - x.at > 3_600_000) c.delete(k);
      const list = [...c.values()].map((x) => x.row);
      const sum = (f: (r: Row) => number) => list.reduce((n, r) => n + f(r), 0);
      // main pool: the busiest one that can be traded here
      const score = (r: Row) => (r.dex.startsWith('uniswap-') ? 1e12 : 0) + r.volume24hUsd + r.liquidityUsd;
      const main = list.reduce((a, b) => (score(b) > score(a) ? b : a));
      const fdv = main.fdvUsd ?? list.find((r) => r.fdvUsd)?.fdvUsd ?? null;
      const mcap = main.mcapUsd ?? list.find((r) => r.mcapUsd)?.mcapUsd ?? null;
      const live = lastPrice.get(main.pool);
      rows.set(token, {
        ...main,
        logo: main.logo || logoUrl.has(token),
        volume24hUsd: sum((r) => r.volume24hUsd),
        liquidityUsd: sum((r) => r.liquidityUsd),
        buys24h: sum((r) => r.buys24h),
        sells24h: sum((r) => r.sells24h),
        fdvUsd: fdv,
        mcapUsd: mcap,
        priceUsd: live && live.token === token && Date.now() - live.at < 300_000 ? live.usd : main.priceUsd,
      });
      seen.set(token, Date.now());
    }
    const okb = rows.get(WOKB);
    if (okb?.priceUsd) okbUsd = okb.priceUsd;
    listAt = Date.now();
  }

  const inc = 'include=base_token,quote_token';
  const PAGES = [
    ...[1, 2, 3, 4, 5].map((n) => ({ path: `/pools?page=${n}&sort=h24_volume_usd_desc&${inc}`, ttl: 240_000 })),
    { path: `/trending_pools?page=1&${inc}`, ttl: 240_000 },
    { path: `/new_pools?page=1&${inc}`, ttl: 120_000 },
  ];
  const pageAt = new Map<string, number>();
  let lastVisit = Date.now();
  async function refreshList() {
    // nobody looking: refresh slowly, just enough to be ready
    const idle = Date.now() - lastVisit > 600_000 ? 5 : 1;
    const due = PAGES.filter((p) => Date.now() - (pageAt.get(p.path) ?? 0) > p.ttl * idle)[0];
    if (!due) return;
    const j = await gt(due.path, { ttl: due.ttl, background: true, wait: 0 });
    if (!j) return;
    pageAt.set(due.path, Date.now());
    take(j);
    for (const [t, at] of seen) if (Date.now() - at > 86_400_000 * 2) { rows.delete(t); seen.delete(t); cands.delete(t); }
    writeAtomic(SNAPSHOT, JSON.stringify({ at: listAt, okbUsd, rows: [...rows.values()], cands: [...cands].map(([k, v]) => [k, [...v]]), logos: [...logoUrl], asked: [...logoAsked], pools: [...poolInfo], links: [...poolsOf].map(([k, v]) => [k, [...v]]) }));
    saveKeys();
  }

  // ---------------------------------------------------------------- live swaps from the chain

  const lastPrice = new Map<string, { token: string; usd: number; at: number }>(); // pool -> live price, and of which of its two tokens
  const tapes = new Map<string, Trade[]>(); // pool -> newest first (pools somebody looked at)
  const series = new Map<string, History>(); // `${pool}:${base timeframe}`
  const word = (data: string, i: number) => BigInt(`0x${data.slice(2 + 64 * i, 66 + 64 * i) || '0'}`);
  const signed = (x: bigint) => (x >> 255n ? x - (1n << 256n) : x);
  const Q96 = 2 ** 96;
  let feedBlock = 0n;
  let feedAt = 0;

  type Log = { address: string; topics: string[]; data: string; transactionHash: string; logIndex: string; blockTimestamp?: string };
  type Swap = { pool: string; token: string; trade: Trade };

  /** One swap log as a trade of the pool's token: price in USD, size and side. Null for pools we do not follow. */
  function decode(l: Log): Swap | null {
    const v = l.topics[0] === SWAP_V2 ? 2 : l.topics[0] === SWAP_V3 ? 3 : 4;
    const pool = (v === 4 ? l.topics[1]! : l.address).toLowerCase();
    const k = keys.get(pool);
    if (!k) return null;
    const [t0, t1] = [k.t0.toLowerCase(), k.t1.toLowerCase()];
    // which side is the token: the one that is not a quote currency (OKB when both are)
    const [q0, q1] = [QUOTES[t0], QUOTES[t1]];
    if (!q0 && !q1) return null;
    const tokenIs0 = q0 && q1 ? !q0.stable : !q0;
    const token = tokenIs0 ? t0 : t1;
    const quote = (tokenIs0 ? q1 : q0)!;
    const dec = QUOTES[token]?.decimals ?? rows.get(token)?.decimals;
    if (dec === undefined) return null;
    const qUsd = quote.stable ? 1 : okbUsd;
    if (!qUsd) return null;
    let a0: bigint, a1: bigint; // what the pool received (+) and paid (-)
    let ratio = 0; // raw token1 per raw token0
    if (v === 2) {
      a0 = word(l.data, 0) - word(l.data, 2);
      a1 = word(l.data, 1) - word(l.data, 3);
      if (a0 !== 0n) ratio = Math.abs(Number(a1) / Number(a0));
    } else {
      a0 = signed(word(l.data, 0));
      a1 = signed(word(l.data, 1));
      if (v === 4) { a0 = -a0; a1 = -a1; } // v4 reports the swapper's side
      const s = Number(word(l.data, 2)) / Q96;
      ratio = s * s;
    }
    if (!(ratio > 0) || !Number.isFinite(ratio)) return null;
    const perToken = tokenIs0 ? ratio : 1 / ratio; // raw quote per raw token
    const priceUsd = perToken * 10 ** (dec - quote.decimals) * qUsd;
    if (!Number.isFinite(priceUsd) || priceUsd <= 0) return null;
    const at = l.blockTimestamp ? Number(l.blockTimestamp) : Math.floor(Date.now() / 1000);
    const tokenAmt = Math.abs(Number(tokenIs0 ? a0 : a1)) / 10 ** dec;
    const quoteUsd = (Math.abs(Number(tokenIs0 ? a1 : a0)) / 10 ** quote.decimals) * qUsd;
    return { pool, token, trade: { id: `${l.transactionHash}:${Number(l.logIndex)}`, tx: l.transactionHash, at, buy: (tokenIs0 ? a0 : a1) < 0n, usd: quoteUsd, amount: tokenAmt, priceUsd, trader: null } };
  }

  function applySwap(l: Log) {
    const x = decode(l);
    if (!x) return;
    const { pool, token, trade } = x;
    const { priceUsd } = trade;
    lastPrice.set(pool, { token, usd: priceUsd, at: Date.now() });
    if (pool === XLAYER.okbUsdPool.toLowerCase()) okbUsd = priceUsd;
    const row = rows.get(token);
    if (row && row.pool === pool) {
      if (row.priceUsd > 0) {
        const f = priceUsd / row.priceUsd;
        if (row.fdvUsd) row.fdvUsd *= f;
        if (row.mcapUsd) row.mcapUsd *= f;
        if (row.change24h !== null && f < 50 && f > 0.02) row.change24h = ((1 + row.change24h / 100) * f - 1) * 100;
      }
      row.priceUsd = priceUsd;
    }
    const tape = tapes.get(pool);
    if (tape && !tape.some((y) => y.id === trade.id)) {
      tape.unshift(trade);
      if (tape.length > 200) tape.length = 200;
    }
    for (const tf of BASE_TFS) {
      const h = series.get(`${pool}:${tf}`);
      if (h) addToBars(h.bars, Number(tf), trade.at, priceUsd, trade.usd);
    }
  }
  function addToBars(bars: Bar[], tf: number, at: number, p: number, usd: number) {
    const t = Math.floor(at / tf) * tf;
    const b = bars[bars.length - 1];
    if (b && t < b[0]) return;
    if (b && b[0] === t) {
      b[2] = Math.max(b[2], p); b[3] = Math.min(b[3], p); b[4] = p; b[5] += usd; b[6] += 1;
    } else {
      const o = b ? b[4] : p;
      bars.push([t, o, Math.max(o, p), Math.min(o, p), p, usd, 1]);
      if (bars.length > 1_200) bars.shift();
    }
  }

  async function pollSwaps() {
    const head = await pub.getBlockNumber({ cacheTime: 0 });
    if (feedBlock === 0n || head - feedBlock > 600n) feedBlock = head - 60n; // after a long gap, start again from now
    while (feedBlock < head) {
      const to = head - feedBlock > 100n ? feedBlock + 100n : head;
      const logs = (await pub.request({ method: 'eth_getLogs', params: [{ fromBlock: `0x${(feedBlock + 1n).toString(16)}`, toBlock: `0x${to.toString(16)}`, topics: [[SWAP_V2, SWAP_V3, SWAP_V4]] }] } as never)) as Log[];
      for (const l of logs) applySwap(l);
      feedBlock = to;
      feedAt = Date.now();
    }
  }

  // ---------------------------------------------------------------- one token

  async function rowOf(token: string): Promise<Row | null> {
    const hit = rows.get(token);
    if (hit) return hit;
    // not on any list: ask GeckoTerminal for its pools, else read the bare facts from the chain
    const j = await gt(`/tokens/${token}/pools?page=1&${inc}`, { ttl: 600_000, wait: 4_000 });
    if (j) take(j);
    if (rows.get(token)) return rows.get(token)!;
    try {
      const at = { abi: erc20, address: token as Hex } as const;
      const [symbol, name, decimals] = await Promise.all([pub.readContract({ ...at, functionName: 'symbol' }), pub.readContract({ ...at, functionName: 'name' }).catch(() => ''), pub.readContract({ ...at, functionName: 'decimals' })]);
      return { address: token, symbol: clean(symbol, 24), name: clean(name || symbol, 60), logo: false, listed: false, kind: 'meme', decimals, priceUsd: 0, change1h: null, change24h: null, volume24hUsd: 0, liquidityUsd: 0, fdvUsd: null, mcapUsd: null, buys24h: 0, sells24h: 0, traders24h: 0, createdAt: 0, pool: '', dex: '', quote: '' };
    } catch {
      return null;
    }
  }

  async function tradablePools(token: string): Promise<MarketPool[]> {
    await discover(token);
    // the deepest few are enough: the ticket quotes every one of them
    const ids = [...(poolsOf.get(token) ?? [])].sort((a, b) => (poolInfo.get(b)?.reserveUsd ?? 0) - (poolInfo.get(a)?.reserveUsd ?? 0)).slice(0, 12);
    const all = await Promise.all(ids.map((id) => poolKey(id)));
    const out: MarketPool[] = [];
    for (const p of all) {
      if (!p) continue;
      const other = p.t0.toLowerCase() === token ? p.t1 : p.t1.toLowerCase() === token ? p.t0 : null;
      if (other && QUOTES[other.toLowerCase()]) out.push({ ...p, reserveUsd: poolInfo.get(p.address)?.reserveUsd ?? 0 });
    }
    saveKeys();
    return out.slice(0, 6);
  }

  /** The pool to chart: the row's main pool, else the first tradable one. */
  async function chartPool(token: string): Promise<string | null> {
    const row = await rowOf(token);
    if (!row) return null;
    if (!row.pool) row.pool = (await tradablePools(token))[0]?.address ?? '';
    if (row.pool) {
      await poolKey(row.pool);
      if (!rows.has(token) && row.pool) { rows.set(token, row); seen.set(token, Date.now()); }
    }
    return row.pool || null;
  }

  async function candles(token: string, tf: string): Promise<Bar[]> {
    const pool = await chartPool(token);
    if (!pool) return [];
    const base = TFS[tf]!;
    const key = `${pool}:${base}`;
    let h = series.get(key);
    if (!h) series.set(key, (h = { at: 0, bars: [], used: 0, job: null }));
    const s = h;
    s.used = Date.now();
    if (Date.now() - s.at > 900_000 && !s.job) {
      s.job = (async () => {
        const side = token === WOKB ? await quoteSide(pool, token) : token;
        const j = await gt(`/pools/${pool}/ohlcv/${HISTORY[base]}&limit=1000&currency=usd&token=${side}`, { ttl: 840_000, wait: 45_000 });
        const list = (j as { data?: { attributes?: { ohlcv_list?: number[][] } } } | null)?.data?.attributes?.ohlcv_list;
        if (!Array.isArray(list)) return;
        const bars = list.map((x) => [x[0]!, x[1]!, x[2]!, x[3]!, x[4]!, x[5]!, 1] as Bar).filter((b) => b.every(Number.isFinite)).sort((a, b) => a[0] - b[0]);
        // keep what the chain feed already saw and the history does not have yet
        const end = bars.length ? bars[bars.length - 1]![0] : 0;
        s.bars = [...bars, ...s.bars.filter((b) => b[0] > end)];
        s.at = Date.now();
      })().catch(() => {}).finally(() => { s.job = null; });
      if (s.at === 0) await Promise.race([s.job, sleep(3_500)]);
    }
    if (!s.bars.length) {
      // history is still on its way: start with the trades read from the chain
      await fillTape(pool, token);
      if (!s.bars.length) for (const x of [...(tapes.get(pool) ?? [])].reverse()) addToBars(s.bars, Number(base), x.at, x.priceUsd, x.usd);
    }
    if (base === tf) return s.bars;
    const size = Number(tf);
    const out: Bar[] = [];
    for (const b of s.bars) {
      const t = Math.floor(b[0] / size) * size;
      const o = out[out.length - 1];
      if (o && o[0] === t) { o[2] = Math.max(o[2], b[2]); o[3] = Math.min(o[3], b[3]); o[4] = b[4]; o[5] += b[5]; o[6] += b[6]; }
      else out.push([t, b[1], b[2], b[3], b[4], b[5], b[6]]);
    }
    return out;
  }
  /** GeckoTerminal wants "base" or "quote" for OKB itself (its v4 pools list the native address, not WOKB). */
  async function quoteSide(pool: string, token: string) {
    const k = await poolKey(pool);
    if (k && k.t0.toLowerCase() !== token && k.t1.toLowerCase() !== token) return NATIVE;
    return token;
  }

  /** The latest trades of a pool, read back from the chain (100 blocks per call, about 1 block a second). */
  const tapeJobs = new Map<string, Promise<void>>();
  const filled = new Map<string, number>();
  function fillTape(pool: string, token: string): Promise<void> {
    if (filled.has(pool)) return Promise.resolve();
    const running = tapeJobs.get(pool);
    if (running) return running;
    const job = (async () => {
      const k = await poolKey(pool);
      if (!k) return;
      if (!tapes.has(pool)) tapes.set(pool, []);
      const head = await pub.getBlockNumber({ cacheTime: 0 });
      const where = k.v === 4 ? { address: XLAYER.poolManager, topics: [SWAP_V4, pool] } : { address: pool, topics: [k.v === 2 ? SWAP_V2 : SWAP_V3] };
      const got: Trade[] = [];
      let quiet = false;
      for (let round = 0; round < 4 && got.length < 40; round++) {
        const parts = await Promise.all(Array.from({ length: 9 }, (_, i) => {
          const to = head - BigInt(100 * (round * 9 + i));
          return (pub.request({ method: 'eth_getLogs', params: [{ ...where, fromBlock: `0x${(to - 99n).toString(16)}`, toBlock: `0x${to.toString(16)}` }] } as never) as Promise<unknown>).then((x) => x as Log[], () => null);
        }));
        for (const p of parts) for (const l of p ?? []) { const d = decode(l); if (d) got.push(d.trade); }
      }
      if (got.length < 25) {
        // a quiet pool: the last trades are further back than we read, GeckoTerminal has them
        quiet = true;
        const j = await gt(`/pools/${pool}/trades`, { ttl: 900_000, wait: 3_000 });
        const list = (j as { data?: { id: string; attributes: Record<string, unknown> }[] } | null)?.data;
        const have = new Set(got.map((x) => x.tx));
        for (const x of (Array.isArray(list) ? list : []).slice(0, 120)) {
          const a = x.attributes;
          const tx = String(a.tx_hash ?? '');
          if (!/^0x[0-9a-f]{64}$/.test(tx) || have.has(tx)) continue;
          quiet = false;
          const to = String(a.to_token_address ?? '').toLowerCase();
          const buy = to === token || (token === WOKB && to === NATIVE);
          got.push({ id: String(x.id), tx, at: Math.floor(Date.parse(String(a.block_timestamp)) / 1000) || 0, buy, usd: num(a.volume_in_usd) ?? 0, amount: num(buy ? a.to_token_amount : a.from_token_amount) ?? 0, priceUsd: num(buy ? a.price_to_in_usd : a.price_from_in_usd) ?? 0, trader: isAddress(String(a.tx_from_address ?? ''), { strict: false }) ? String(a.tx_from_address) : null });
        }
      }
      const tape = tapes.get(pool) ?? [];
      const ids = new Set(tape.map((x) => x.id));
      tapes.set(pool, [...tape, ...got.filter((x) => !ids.has(x.id))].sort((a, b) => b.at - a.at).slice(0, 200));
      if (!quiet) filled.set(pool, Date.now());
      else setTimeout(() => tapeJobs.delete(pool), 30_000).unref();
      if (!quiet) tapeJobs.delete(pool);
    })().catch(() => { tapeJobs.delete(pool); });
    tapeJobs.set(pool, job);
    return job;
  }

  async function trades(token: string): Promise<Trade[]> {
    const pool = await chartPool(token);
    if (!pool) return [];
    await fillTape(pool, token);
    const top = (tapes.get(pool) ?? []).slice(0, 60);
    // the wallet behind a trade is the sender of its transaction
    const missing = top.filter((x) => !x.trader).slice(0, 20);
    await Promise.all(missing.map((x) => pub.getTransaction({ hash: x.tx as Hex }).then((r) => { x.trader = r.from; }, () => {})));
    return top;
  }

  // ---------------------------------------------------------------- start

  try {
    const s = JSON.parse(readFileSync(SNAPSHOT, 'utf8')) as { at: number; okbUsd: number; rows: Row[]; cands?: [string, [string, { row: Row; at: number }][]][]; logos: [string, string][]; asked?: [string, number][]; pools: [string, { dex: string; reserveUsd: number; createdAt: number }][]; links: [string, string[]][] };
    if (Date.now() - s.at < 86_400_000) {
      okbUsd = s.okbUsd;
      listAt = s.at;
      for (const r of s.rows) { rows.set(r.address, r); seen.set(r.address, s.at); }
      for (const [k, v] of s.cands ?? []) cands.set(k, new Map(v));
      for (const [k, v] of s.logos) logoUrl.set(k, v);
      for (const [k, v] of s.asked ?? []) logoAsked.set(k, v);
      for (const [k, v] of s.pools) poolInfo.set(k, v);
      for (const [k, v] of s.links) poolsOf.set(k, new Set(v));
    }
  } catch {
    /* first run */
  }

  const sparks = sparkHistory({
    pub, file: join(DATA, 'sparks.json'), writeAtomic, quotes: QUOTES,
    rows: () => [...rows.values()].flatMap((r) => {
      const k = r.pool ? keys.get(r.pool) : null;
      return k ? [{ token: r.address, decimals: r.decimals, priceUsd: r.priceUsd, pool: k }] : [];
    }),
  });
  setTimeout(() => void sparks.refresh().catch(() => {}), 4_000).unref();

  let polling = false;
  const every = (ms: number, f: () => Promise<void>) => setInterval(() => void f().catch(() => {}), ms).unref();
  every(3_000, async () => {
    if (polling) return;
    polling = true;
    try { await pollSwaps(); } finally { polling = false; }
  });
  every(4_000, refreshList);
  every(60_000, sparks.refresh);
  // learn the pool keys of listed tokens a few at a time, so the feed can price them
  every(5_000, async () => {
    const todo = [...rows.values()].filter((r) => r.pool && !keys.has(r.pool) && r.dex.startsWith('uniswap-')).slice(0, 4);
    await Promise.all(todo.map((r) => poolKey(r.pool)));
    saveKeys();
  });
  // logos of tokens CoinGecko does not list: one info page at a time, busiest tokens first, asked again after a day
  every(40_000, async () => {
    const r = [...rows.values()].filter((x) => !logoUrl.has(x.address) && Date.now() - (logoAsked.get(x.address) ?? 0) > 86_400_000).sort((a, b) => b.volume24hUsd - a.volume24hUsd)[0];
    if (!r) return;
    const j = (await gt(`/tokens/${r.address}/info`, { ttl: 3_600_000, background: true, wait: 0 })) as { data?: { attributes?: { image_url?: string } } } | null;
    if (!j) return;
    logoAsked.set(r.address, Date.now());
    const url = j.data?.attributes?.image_url;
    if (url && /^https:/.test(url) && !url.includes('missing')) { logoUrl.set(r.address, url); r.logo = true; }
  });
  every(60_000, async () => {
    for (const [k, s] of series) if (Date.now() - s.used > 1_800_000) series.delete(k);
    if (tapes.size > 400) for (const k of [...tapes.keys()].slice(0, 200)) { tapes.delete(k); filled.delete(k); }
  });
  void refreshList().catch(() => {});

  // ---------------------------------------------------------------- routes

  const bad = { error: 'bad address' };
  const tokenArg = (raw: string) => (isAddress(raw, { strict: false }) ? (raw.toLowerCase() === NATIVE ? WOKB : raw.toLowerCase()) : null);
  app.use('/market/*', async (c, next) => {
    if (limited(ipOf(c), 'market', 400, 60_000)) return c.json({ error: 'too many requests, try again in a minute' }, 429);
    lastVisit = Date.now();
    await next();
  });

  app.get('/market/tokens', (c) => c.json({ at: Math.floor(listAt / 1000), live: Date.now() - feedAt < 30_000, okbUsd, tokens: [...rows.values()].filter((r) => r.pool && r.priceUsd > 0).sort((a, b) => b.volume24hUsd - a.volume24hUsd) }));

  app.get('/market/sparks', (c) => c.json(sparks.all()));

  app.get('/market/token/:address', async (c) => {
    const token = tokenArg(c.req.param('address'));
    if (!token) return c.json(bad, 400);
    const caisson = await client.readContract({ abi: caissonLauncherAbi, address: d.launcher, functionName: 'isCaisson', args: [getAddress(token)] }).catch(() => false);
    if (caisson) return c.json({ token: rows.get(token) ?? null, caisson: true, pools: [], okbUsd });
    const row = await rowOf(token);
    if (!row) return c.json({ error: 'not a token on X Layer' }, 404);
    const pools = await tradablePools(token);
    await chartPool(token);
    return c.json({ token: rows.get(token) ?? row, caisson: false, pools, okbUsd });
  });

  app.get('/market/candles/:address', async (c) => {
    const token = tokenArg(c.req.param('address'));
    const tf = c.req.query('tf') ?? '300';
    if (!token || !TFS[tf]) return c.json(bad, 400);
    return c.json((await candles(token, tf)).slice(-400).map(([t, o, h, l, cl, v, n]) => ({ t, o, h, l, c: cl, v, n })));
  });

  app.get('/market/trades/:address', async (c) => {
    const token = tokenArg(c.req.param('address'));
    if (!token) return c.json(bad, 400);
    return c.json(await trades(token));
  });

  app.get('/market/search', async (c) => {
    const q = clean(c.req.query('q'), 60).toLowerCase();
    if (q.length < 2) return c.json([]);
    const match = () => [...rows.values()].filter((r) => r.priceUsd > 0 && (r.symbol.toLowerCase().includes(q) || r.name.toLowerCase().includes(q) || r.address === q)).sort((a, b) => Number(b.listed) - Number(a.listed) || b.volume24hUsd - a.volume24hUsd).slice(0, 12);
    if (/^0x[0-9a-f]{40}$/.test(q)) {
      const r = await rowOf(q);
      return c.json(r ? [r] : []);
    }
    if (match().length < 5 && !limited(ipOf(c), 'market-search', 6, 60_000)) take(await gt(`https://api.geckoterminal.com/api/v2/search/pools?query=${encodeURIComponent(q)}&network=x-layer&${inc}`, { ttl: 600_000, wait: 1_500 }));
    return c.json(match());
  });

  app.get('/market/logo/:address', async (c) => {
    const token = tokenArg(c.req.param('address'));
    const none = () => c.body(null, 404, { 'Cache-Control': 'public, max-age=3600' });
    if (!token) return none();
    const file = join(LOGOS, token);
    const send = (b: Buffer, type: string) => new Response(new Uint8Array(b), { headers: { 'Content-Type': type, 'Cache-Control': 'public, max-age=604800', 'X-Content-Type-Options': 'nosniff' } });
    const kind = (b: Buffer) => (b[0] === 0x89 && b[1] === 0x50 ? 'image/png' : b[0] === 0xff && b[1] === 0xd8 ? 'image/jpeg' : b.toString('ascii', 8, 12) === 'WEBP' ? 'image/webp' : b.toString('ascii', 0, 4) === 'GIF8' ? 'image/gif' : null);
    if (existsSync(file)) {
      const b = readFileSync(file);
      return send(b, kind(b) ?? 'application/octet-stream');
    }
    const url = logoUrl.get(token);
    if (!url || !/^https:\/\/(coin-images\.coingecko\.com|assets\.coingecko\.com|assets\.geckoterminal\.com)\//.test(url)) return none();
    try {
      const r = await fetch(url, { signal: AbortSignal.timeout(8_000), redirect: 'error' });
      const b = Buffer.from(await r.arrayBuffer());
      const type = r.ok && b.length < 600_000 ? kind(b) : null;
      if (!type) return none();
      writeAtomic(file, b);
      return send(b, type);
    } catch {
      return none();
    }
  });

  /** The figures the Trade page shows for this token, if it is on the list (used by Scan). */
  return { known: (token: string) => rows.get(token.toLowerCase()) ?? null };
}
