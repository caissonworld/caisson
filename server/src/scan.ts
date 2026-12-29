import { gt } from './gt';
import { getAddress, parseAbi, toFunctionSelector, zeroAddress, type Hex, type PublicClient } from 'viem';
import { caissonLauncherAbi } from '../../shared/abi';
import type { Deployment } from '../../shared/deployments';

/**
 * CAISSON Scan: what can be learned about any X Layer token before buying it.
 *
 * Rule of this project: a script can prove that something IS there, never that it is NOT. So a risky feature that
 * is found is "warn"; one that is not found is "unknown" (absence is not proof), unless the token is a CAISSON
 * coin, whose code we deployed ourselves and know exactly ("pass"). No accusing words ("scam", "safe") anywhere.
 *
 * Sources: the chain (bytecode, calls), our indexer (CAISSON coins), GeckoTerminal (pools, holders, flags; keyless),
 * Sourcify (published source; keyless).
 */

export type Status = 'pass' | 'warn' | 'unknown' | 'info';
export type Check = { id: string; group: 'contract' | 'liquidity' | 'holders' | 'activity' | 'names'; status: Status; title: string; detail: string };
export type ScanResult = {
  address: Hex;
  scannedAt: number;
  token: { name: string | null; symbol: string | null; decimals: number | null; totalSupply: string | null; isContract: boolean };
  caisson: boolean;
  market: { priceUsd: number | null; fdvUsd: number | null; liquidityUsd: number | null; volume24hUsd: number | null; pools: Pool[] };
  holders: { count: number | null; top10Pct: number | null; source: string | null };
  lookalikes: { address: string; name: string; symbol: string; source: string }[];
  checks: Check[];
  summary: { warn: number; unknown: number; pass: number };
};
type Pool = { address: string; name: string; dex: string; reserveUsd: number; createdAt: string | null };

const BURNS = new Set(['0x000000000000000000000000000000000000dead', zeroAddress]);
/** Proxy implementation slots: EIP-1967, and the older ZeppelinOS slot used by Circle's USDC. */
const IMPL_SLOTS = [
  '0x360894a13ba1a3210667c828492db98dca3e2076cc3735a920a3ca505d382bbc',
  '0x7050c9e0f4ca769c69bd3a8ef740bc37934f8e2c036e5a723fd8ee048ed3f8c3',
] as const;

const erc20 = parseAbi([
  'function name() view returns (string)',
  'function symbol() view returns (string)',
  'function decimals() view returns (uint8)',
  'function totalSupply() view returns (uint256)',
  'function owner() view returns (address)',
  'function balanceOf(address) view returns (uint256)',
]);

/** Risky functions recognised by their selectors in the bytecode (PUSH4 <selector>). */
const RISKY: { id: string; title: string; sigs: string[] }[] = [
  { id: 'mint', title: 'Can create new tokens', sigs: ['mint(address,uint256)', 'mint(uint256)', 'mintTo(address,uint256)', '_mint(address,uint256)'] },
  {
    id: 'blacklist',
    title: 'Can block wallets',
    sigs: ['blacklist(address)', 'addToBlacklist(address)', 'setBlacklist(address,bool)', 'isBlacklisted(address)', 'setBots(address[],bool)', 'blockBots(address[])', 'addBots(address[])'],
  },
  { id: 'pause', title: 'Can pause transfers', sigs: ['pause()', 'setPaused(bool)', 'setTradingEnabled(bool)', 'enableTrading()', 'openTrading()'] },
  {
    id: 'fees',
    title: 'Owner can change fees',
    sigs: ['setTaxFee(uint256)', 'setFees(uint256,uint256)', 'setFee(uint256)', 'setBuyFee(uint256)', 'setSellFee(uint256)', 'updateFees(uint256,uint256)', 'setTaxes(uint256,uint256)', 'setBuyTax(uint256)', 'setSellTax(uint256)'],
  },
  { id: 'limits', title: 'Owner can limit buys or wallets', sigs: ['setMaxTxAmount(uint256)', 'setMaxWalletSize(uint256)', 'setMaxWallet(uint256)', 'setMaxTxPercent(uint256)'] },
];
const RISKY_SEL = RISKY.map((r) => ({ ...r, sels: r.sigs.map((s) => toFunctionSelector(`function ${s}`).slice(2)) }));

async function getJson(url: string, ms = 8_000): Promise<unknown | null> {
  try {
    const r = await fetch(url, { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(ms) });
    if (!r.ok) return null;
    return await r.json();
  } catch {
    return null;
  }
}
const num = (v: unknown) => (v === null || v === undefined || v === '' || Number.isNaN(Number(v)) ? null : Number(v));
const pct = (x: number) => `${x.toFixed(x < 10 ? 1 : 0)}%`;
const usd = (x: number) => `$${x >= 1000 ? Math.round(x).toLocaleString('en-US') : x.toFixed(2)}`;

/** What our own market list knows; it stands in when GeckoTerminal does not answer. */
export type Known = { priceUsd: number; fdvUsd: number | null; liquidityUsd: number; volume24hUsd: number };

export async function scanToken(client: PublicClient, d: Deployment, indexer: string, raw: string, known: Known | null = null): Promise<ScanResult> {
  const address = getAddress(raw) as Hex;
  const lower = address.toLowerCase();
  const checks: Check[] = [];
  const add = (c: Check) => checks.push(c);

  // ---------------------------------------------------------------- chain basics
  const code = (await client.getCode({ address }).catch(() => undefined)) ?? '0x';
  const isContract = code.length > 2;
  const call = async <T>(fn: 'name' | 'symbol' | 'decimals' | 'totalSupply' | 'owner'): Promise<T | null> =>
    isContract ? ((await client.readContract({ abi: erc20, address, functionName: fn }).catch(() => null)) as T | null) : null;
  const [name, symbol, decimals, totalSupply, owner] = await Promise.all([
    call<string>('name'),
    call<string>('symbol'),
    call<number>('decimals'),
    call<bigint>('totalSupply'),
    call<Hex>('owner'),
  ]);
  const caisson = isContract
    ? await client.readContract({ abi: caissonLauncherAbi, address: d.launcher, functionName: 'isCaisson', args: [address] }).catch(() => false)
    : false;

  // ---------------------------------------------------------------- outside sources (in parallel)
  const [gtInfo, gtPools, gtToken, sourcify, ours] = await Promise.all([
    gt(`/tokens/${lower}/info`, { ttl: 3_600_000 }),
    gt(`/tokens/${lower}/pools?page=1&include=base_token,quote_token`, { ttl: 600_000 }),
    gt(`/tokens/${lower}`, { ttl: 300_000 }),
    getJson(`https://sourcify.dev/server/v2/contract/196/${address}`),
    caisson ? getJson(`${indexer}/coins/${lower}`) : Promise.resolve(null),
  ]);
  const info = (gtInfo as { data?: { attributes?: Record<string, unknown> } } | null)?.data?.attributes ?? null;
  const tokenAttr = (gtToken as { data?: { attributes?: Record<string, unknown> } } | null)?.data?.attributes ?? null;
  const pools: Pool[] = ((gtPools as { data?: { attributes: Record<string, unknown>; relationships?: { dex?: { data?: { id?: string } } } }[] } | null)?.data ?? []).map((p) => ({
    address: String(p.attributes.address ?? ''),
    name: String(p.attributes.name ?? ''),
    dex: p.relationships?.dex?.data?.id ?? '',
    reserveUsd: num(p.attributes.reserve_in_usd) ?? 0,
    createdAt: (p.attributes.pool_created_at as string | null) ?? null,
  }));
  type Ours = { coin: Record<string, unknown> & { creator: string; taxBps: number; holderBps: number; burnBps: number; platformBps: number; dividend: boolean; antiSnipe: boolean; createdAt: string; symbol: string; name: string } };
  const coin = (ours as Ours | null)?.coin ?? null;

  // ---------------------------------------------------------------- contract
  if (!isContract) {
    add({ id: 'contract', group: 'contract', status: 'warn', title: 'Not a token contract', detail: 'There is no contract code at this address on X Layer.' });
  } else if (caisson) {
    add({
      id: 'caisson',
      group: 'contract',
      status: 'pass',
      title: 'Launched on CAISSON',
      detail: 'Standard CAISSON code: fixed supply, no owner, no minting, no pausing, no wallet blocking and no transfer tax. Terms are fixed at launch.',
    });
  }

  if (isContract && !caisson) {
    let implAddr: Hex | null = null;
    for (const slot of IMPL_SLOTS) {
      const impl = await client.getStorageAt({ address, slot }).catch(() => null);
      if (impl && BigInt(impl) !== 0n) {
        implAddr = `0x${impl.slice(-40)}` as Hex;
        break;
      }
    }
    if (implAddr) {
      add({ id: 'proxy', group: 'contract', status: 'warn', title: 'Upgradeable contract', detail: `The code lives in ${implAddr} and can be replaced by whoever controls the proxy.` });
    }
    const scanned = implAddr ? `${code}${(await client.getCode({ address: implAddr }).catch(() => '0x')) ?? ''}` : code;
    const hex = scanned.toLowerCase();

    if (owner === null) {
      add({ id: 'owner', group: 'contract', status: 'unknown', title: 'Owner unknown', detail: 'The contract has no standard owner() function; it may still have other admin roles.' });
    } else if (BURNS.has(owner.toLowerCase())) {
      add({ id: 'owner', group: 'contract', status: 'pass', title: 'Ownership renounced', detail: 'owner() is the zero or burn address.' });
    } else {
      add({ id: 'owner', group: 'contract', status: 'warn', title: 'Has an owner', detail: `owner() is ${owner}. Owner-only functions can still be used.` });
    }

    for (const r of RISKY_SEL) {
      // Dispatchers push a selector with PUSH4 (0x63), or PUSH3 (0x62) when its first byte is zero.
      const found = r.sels.filter((s) => hex.includes(`63${s}`) || (s.startsWith('00') && hex.includes(`62${s.slice(2)}`)));
      if (found.length) {
        const names = r.sigs.filter((_, i) => found.includes(r.sels[i]!)).map((s) => s.split('(')[0]);
        add({ id: r.id, group: 'contract', status: 'warn', title: r.title, detail: `Found in the code: ${names.join(', ')}.` });
      } else {
        add({ id: r.id, group: 'contract', status: 'unknown', title: `Not found: ${r.title.toLowerCase()}`, detail: 'No known function for this was found in the code. That is not proof it cannot happen.' });
      }
    }
  }

  if (isContract) {
    const match = (sourcify as { match?: string | null } | null)?.match ?? null;
    add(
      match
        ? { id: 'verified', group: 'contract', status: 'pass', title: 'Source code published', detail: `Sourcify has the source code (${match === 'exact_match' ? 'exact match' : 'partial match'}).` }
        : { id: 'verified', group: 'contract', status: 'unknown', title: 'Source code not found', detail: 'Sourcify has no published source for this contract (OKLink was not checked).' },
    );
    const honeypot = info?.is_honeypot;
    if (honeypot === 'yes' || honeypot === true) {
      add({ id: 'honeypot', group: 'contract', status: 'warn', title: 'Selling may be blocked', detail: 'GeckoTerminal flags this token as a possible honeypot.' });
    } else if (!caisson) {
      add({ id: 'honeypot', group: 'contract', status: 'unknown', title: 'Selling not tested', detail: honeypot === 'no' ? 'GeckoTerminal does not flag it; that is not proof that selling always works.' : 'No outside data on whether selling works.' });
    }
  }

  // ---------------------------------------------------------------- liquidity
  const liquidityUsd = num(tokenAttr?.total_reserve_in_usd) ?? (pools.length ? pools.reduce((s, p) => s + p.reserveUsd, 0) : known?.liquidityUsd || null);
  if (caisson) {
    add({ id: 'lpLock', group: 'liquidity', status: 'pass', title: 'Launch liquidity locked forever', detail: 'The whole launch position sits in the CAISSON pool; the launcher has no way to remove it.' });
  } else if (!isContract) {
    // nothing to check
  } else if (pools.length === 0) {
    add(
      liquidityUsd
        ? { id: 'lpLock', group: 'liquidity', status: 'unknown', title: 'Liquidity lock unknown', detail: 'The pool list was not available, so locks were not checked.' }
        : { id: 'liquidity', group: 'liquidity', status: 'unknown', title: 'No pool found', detail: 'GeckoTerminal lists no pool for this token on X Layer.' },
    );
  } else {
    const main = [...pools].sort((a, b) => b.reserveUsd - a.reserveUsd)[0]!;
    if (main.dex.includes('v2')) {
      const pair = getAddress(main.address);
      const [lpSupply, dead, zero] = await Promise.all([
        client.readContract({ abi: erc20, address: pair, functionName: 'totalSupply' }).catch(() => null),
        client.readContract({ abi: erc20, address: pair, functionName: 'balanceOf', args: ['0x000000000000000000000000000000000000dEaD'] }).catch(() => null),
        client.readContract({ abi: erc20, address: pair, functionName: 'balanceOf', args: [zeroAddress] }).catch(() => null),
      ]);
      const burned = lpSupply && lpSupply > 0n && dead !== null && zero !== null ? Number(((dead + zero) * 10_000n) / lpSupply) / 100 : null;
      add(
        burned !== null && burned >= 95
          ? { id: 'lpLock', group: 'liquidity', status: 'pass', title: 'Main pool liquidity burned', detail: `${pct(burned)} of the ${main.name} LP tokens are at the burn address.` }
          : { id: 'lpLock', group: 'liquidity', status: 'unknown', title: 'Liquidity lock unknown', detail: burned === null ? 'Could not read the LP tokens.' : `${pct(burned)} of the LP tokens are burned; the rest may or may not be locked elsewhere.` },
      );
    } else {
      add({ id: 'lpLock', group: 'liquidity', status: 'unknown', title: 'Liquidity lock unknown', detail: `The main pool is on ${main.dex}; positions there are not checked for locks.` });
    }
  }
  if (liquidityUsd !== null) {
    add(
      liquidityUsd < 1_000
        ? { id: 'depth', group: 'liquidity', status: 'warn', title: 'Thin liquidity', detail: `About ${usd(liquidityUsd)} in pools: small trades move the price a lot.` }
        : { id: 'depth', group: 'liquidity', status: 'info', title: 'Liquidity', detail: pools.length ? `About ${usd(liquidityUsd)} in ${pools.length} pool(s).` : `About ${usd(liquidityUsd)} in pools.` },
    );
  }

  // ---------------------------------------------------------------- holders
  let holdersCount: number | null = null;
  let top10: number | null = null;
  let holderSource: string | null = null;
  if (caisson) {
    const rows = (await getJson(`${indexer}/coins/${lower}/holders`)) as { address: string; share: number; tag?: string }[] | null;
    if (rows) {
      const people = rows.filter((r) => r.tag !== 'pool' && r.tag !== 'burned' && r.tag !== 'contract');
      top10 = people.slice(0, 10).reduce((s, r) => s + r.share, 0);
      holderSource = 'CAISSON indexer (pool and burn address left out)';
      const creatorRow = rows.find((r) => r.tag === 'creator');
      if (creatorRow) {
        add({ id: 'devHolding', group: 'holders', status: creatorRow.share > 10 ? 'warn' : 'info', title: 'Creator holding', detail: `The creator holds ${pct(creatorRow.share)} of the supply.` });
      }
    }
    holdersCount = Number((coin as Record<string, unknown> | null)?.holders ?? NaN);
    if (Number.isNaN(holdersCount)) holdersCount = null;
  } else if (info?.holders) {
    const h = info.holders as { count?: number; distribution_percentage?: { top_10?: string } };
    holdersCount = num(h.count);
    top10 = num(h.distribution_percentage?.top_10);
    holderSource = 'GeckoTerminal (may include pool addresses)';
    const dev = num(info.developer_holding_percentage);
    if (dev !== null) {
      add({ id: 'devHolding', group: 'holders', status: dev > 10 ? 'warn' : 'info', title: 'Developer holding', detail: `GeckoTerminal puts the developer wallet at ${pct(dev)}.` });
    }
  }
  if (top10 !== null) {
    add(
      top10 > 50
        ? { id: 'concentration', group: 'holders', status: 'warn', title: 'Few wallets hold most of it', detail: `The 10 largest holders have ${pct(top10)}. Source: ${holderSource}.` }
        : { id: 'concentration', group: 'holders', status: 'info', title: 'Holder spread', detail: `The 10 largest holders have ${pct(top10)}. Source: ${holderSource}.` },
    );
  } else if (isContract) {
    add({ id: 'concentration', group: 'holders', status: 'unknown', title: 'Holder spread unknown', detail: 'No holder data for this token yet.' });
  }

  // ---------------------------------------------------------------- activity (CAISSON coins: our own data)
  if (caisson && coin) {
    const createdAt = BigInt(String(coin.createdAt));
    const trades = ((await getJson(`${indexer}/coins/${lower}/trades?limit=500`)) as { isBuy: boolean; firstBuy: boolean; tokenAmount: string; timestamp: string; trader: string }[] | null) ?? [];
    const early = trades.filter((t) => t.isBuy && !t.firstBuy && BigInt(t.timestamp) - createdAt < 120n);
    const earlyShare = early.reduce((s, t) => s + Number(BigInt(t.tokenAmount) / 10n ** 12n), 0) / 1e15 * 100; // % of 1e9 supply
    add(
      earlyShare > 10
        ? { id: 'snipers', group: 'activity', status: 'warn', title: 'Heavy buying in the first 2 minutes', detail: `${early.length} buys took ${pct(earlyShare)} of the supply in the first 2 minutes.` }
        : { id: 'snipers', group: 'activity', status: 'info', title: 'First 2 minutes', detail: `${early.length} buys took ${pct(earlyShare)} of the supply. Anti-sniper rule: ${coin.antiSnipe ? 'on' : 'off'}.` },
    );
    add({
      id: 'terms',
      group: 'activity',
      status: 'info',
      title: 'Trade tax',
      detail: `${coin.taxBps / 100}% on buys and sells, fixed. ${coin.dividend ? `Dividend coin: ${coin.holderBps / 100}% of it to holders, ${coin.burnBps / 100}% to buyback-and-burn.` : 'Paid to the creator.'} Platform share locked at ${coin.platformBps / 100}%.`,
    });
    const theirs = ((await getJson(`${indexer}/coins?creator=${coin.creator}&limit=200`)) as { address: string; mcapUsd: number }[] | null) ?? [];
    const others = theirs.filter((x) => x.address !== lower);
    add({
      id: 'devHistory',
      group: 'activity',
      status: others.length >= 5 ? 'warn' : 'info',
      title: 'Creator history',
      detail: others.length ? `This creator launched ${others.length} other coin(s) on CAISSON.` : 'First coin from this creator on CAISSON.',
    });
  }

  // ---------------------------------------------------------------- lookalikes
  const sym = (symbol ?? coin?.symbol ?? '').trim();
  const lookalikes: ScanResult['lookalikes'] = [];
  if (sym) {
    const same = ((await getJson(`${indexer}/coins?q=${encodeURIComponent(sym)}&limit=50`)) as { address: string; name: string; symbol: string }[] | null) ?? [];
    for (const x of same) if (x.symbol.toLowerCase() === sym.toLowerCase() && x.address !== lower) lookalikes.push({ address: x.address, name: x.name, symbol: x.symbol, source: 'CAISSON' });
    const search = (await gt(`https://api.geckoterminal.com/api/v2/search/pools?query=${encodeURIComponent(sym)}&network=x-layer`, { ttl: 3_600_000 })) as {
      data?: { attributes: { name: string }; relationships?: { base_token?: { data?: { id?: string } } } }[];
    } | null;
    for (const p of search?.data ?? []) {
      const base = (p.relationships?.base_token?.data?.id ?? '').replace(/^x-layer_/, '').toLowerCase();
      const baseSym = p.attributes.name.split('/')[0]!.trim();
      if (base && base !== lower && baseSym.toLowerCase() === sym.toLowerCase() && !lookalikes.some((l) => l.address === base)) {
        lookalikes.push({ address: base, name: baseSym, symbol: baseSym, source: 'GeckoTerminal' });
      }
    }
    add(
      lookalikes.length
        ? { id: 'lookalike', group: 'names', status: 'warn', title: 'Same ticker elsewhere', detail: `${lookalikes.length} other token(s) on X Layer use the ticker ${sym}. Check the address.` }
        : { id: 'lookalike', group: 'names', status: 'info', title: 'Ticker', detail: `No other token with the ticker ${sym} was found (CAISSON and GeckoTerminal).` },
    );
  }

  const summary = {
    warn: checks.filter((c) => c.status === 'warn').length,
    unknown: checks.filter((c) => c.status === 'unknown').length,
    pass: checks.filter((c) => c.status === 'pass').length,
  };
  return {
    address,
    scannedAt: Math.floor(Date.now() / 1000),
    token: { name, symbol, decimals, totalSupply: totalSupply?.toString() ?? null, isContract },
    caisson,
    market: {
      // CAISSON coins: our own indexer knows the pool exactly; other tokens: GeckoTerminal
      priceUsd: num(tokenAttr?.price_usd) ?? num((coin as Record<string, unknown> | null)?.priceUsd) ?? (known?.priceUsd || null),
      fdvUsd: num(tokenAttr?.fdv_usd) ?? num((coin as Record<string, unknown> | null)?.mcapUsd) ?? known?.fdvUsd ?? null,
      liquidityUsd,
      volume24hUsd: num((tokenAttr?.volume_usd as { h24?: string } | undefined)?.h24) ?? num((coin as Record<string, unknown> | null)?.volume24hUsd) ?? known?.volume24hUsd ?? null,
      pools,
    },
    holders: { count: holdersCount, top10Pct: top10, source: holderSource },
    lookalikes,
    checks,
    summary,
  };
}
