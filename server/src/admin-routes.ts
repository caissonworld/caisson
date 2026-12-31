import type { Hono } from 'hono';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { encodeFunctionData, isAddress, parseEther, zeroAddress, type Hex, type PublicClient } from 'viem';
import { caissonBoostAbi, caissonHookAbi, caissonLauncherAbi } from '../../shared/abi';
import { HIDE_MAX_AGE_SECONDS, hideMessage } from '../../shared/admin';
import { NATIVE, XLAYER, type Deployment } from '../../shared/deployments';
import { cleanText } from '../../shared/profile';
import { MEME_QUOTES, STOCK_QUOTES, memeOkb, memePriceRead, stockQuote, stockUsdFromSqrt, tokenQuote, type MemeQuote, type StockQuote } from '../../shared/quotes';
import { ADMIN_HTML } from './admin-page';

type Ctx = {
  app: Hono;
  client: PublicClient;
  d: Deployment;
  net: string;
  DATA: string;
  writeAtomic: (path: string, body: string) => void;
  limited: (ip: string, bucket: string, max: number, windowMs: number) => boolean;
  ipOf: (c: { req: { header: (n: string) => string | undefined } }) => string;
};

const PLAN_DURATIONS = [3_600, 21_600, 86_400];
/** A stock or meme pair starts at the same dollar values as the USDC pair: market cap $3,000 / $5,000, first buy up to $85 / $153. */
const PAIR_USD = { mcapLow: 3_000, mcapHigh: 5_000, firstBuyLow: 85, firstBuyHigh: 153 };
const slot0Abi = [{ type: 'function', name: 'slot0', stateMutability: 'view', inputs: [], outputs: [{ type: 'uint160' }, { type: 'int24' }, { type: 'uint16' }, { type: 'uint16' }, { type: 'uint16' }, { type: 'uint8' }, { type: 'bool' }] }] as const;

/**
 * Moderation (hide a coin from the website; nothing changes on chain) and the owner's admin page. The server only
 * reads the chain and builds calldata; the owner signs every change in their own wallet.
 */
export function adminRoutes({ app, client, d, net, DATA, writeAtomic, limited, ipOf }: Ctx) {
  const HIDDEN = join(DATA, 'hidden.json');
  type HiddenMap = Record<string, { hidden: boolean; reason: string; at: number }>;
  const readHidden = (): HiddenMap => (existsSync(HIDDEN) ? (JSON.parse(readFileSync(HIDDEN, 'utf8')) as HiddenMap) : {});
  const hiddenList = () =>
    Object.entries(readHidden())
      .filter(([, v]) => v.hidden)
      .map(([coin, v]) => ({ coin, reason: v.reason, at: v.at }));
  const L = { abi: caissonLauncherAbi, address: d.launcher } as const;

  app.get('/hidden', (c) => c.json({ coins: hiddenList() }));

  app.get('/admin/hide-message', (c) => {
    const coin = c.req.query('coin') ?? '';
    if (!isAddress(coin)) return c.json({ error: 'invalid coin address' }, 400);
    const reason = cleanText(c.req.query('reason')).slice(0, 80);
    return c.json({ message: hideMessage(coin, c.req.query('hidden') === 'true', reason, Number(c.req.query('timestamp'))) });
  });

  app.post('/admin/hidden', async (c) => {
    if (limited(ipOf(c), 'admin', 60, 3_600_000)) return c.json({ error: 'too many requests' }, 429);
    let raw: Record<string, unknown>;
    try {
      raw = await c.req.json();
    } catch {
      return c.json({ error: 'send JSON' }, 400);
    }
    const coin = String(raw.coin ?? '');
    if (!isAddress(coin)) return c.json({ error: 'invalid coin address' }, 400);
    const hidden = raw.hidden === true;
    const reason = cleanText(raw.reason).slice(0, 80);
    const timestamp = Number(raw.timestamp);
    if (!Number.isInteger(timestamp) || Math.abs(Math.floor(Date.now() / 1000) - timestamp) > HIDE_MAX_AGE_SECONDS) {
      return c.json({ error: 'signature expired, try again' }, 400);
    }
    const signature = typeof raw.signature === 'string' && /^0x[0-9a-fA-F]+$/.test(raw.signature) ? (raw.signature as Hex) : null;
    if (!signature) return c.json({ error: 'signature missing' }, 400);
    const map = readHidden();
    const prev = map[coin.toLowerCase()];
    if (prev && timestamp <= prev.at) return c.json({ error: 'there is already an equal or newer change' }, 409);
    const owner = await client.readContract({ ...L, functionName: 'owner' }).catch(() => null);
    if (!owner) return c.json({ error: 'could not read the launcher owner' }, 503);
    const ok = await client.verifyMessage({ address: owner, message: hideMessage(coin, hidden, reason, timestamp), signature }).catch(() => false);
    if (!ok) return c.json({ error: 'not signed by the launcher owner' }, 403);
    map[coin.toLowerCase()] = { hidden, reason, at: timestamp };
    writeAtomic(HIDDEN, JSON.stringify(map));
    return c.json({ ok: true, coins: hiddenList() });
  });

  /** Dollars per OKB, from the deep USDC/WOKB pool (token0 = USDC 6 decimals, token1 = WOKB 18). */
  const okbFromSqrt = (sqrtP: bigint) => {
    const raw = (Number(sqrtP) / 2 ** 96) ** 2;
    return raw > 0 ? 1e12 / raw : 0;
  };
  /** Dollars per whole token of a stock or meme pair, read from its pool right now. */
  const pairUsd = async (s: StockQuote | MemeQuote) => {
    const stock = stockQuote(s.address);
    let usd = 0;
    if (stock) usd = stockUsdFromSqrt(stock, (await client.readContract({ abi: slot0Abi, address: stock.pool, functionName: 'slot0' }))[0]);
    else {
      const [okb, r] = await Promise.all([
        client.readContract({ abi: slot0Abi, address: XLAYER.okbUsdPool, functionName: 'slot0' }),
        client.readContract(memePriceRead(s as MemeQuote) as never) as Promise<readonly unknown[]>,
      ]);
      usd = memeOkb(s as MemeQuote, r) * okbFromSqrt(okb[0]);
    }
    if (!(usd > 0)) throw new Error(`could not read the price of ${s.name}`);
    return usd;
  };
  /** Dollars as raw units of an 18-decimal token priced at `usd`, rounded to six digits after the point. */
  const pairUnits = (dollars: number, usd: number) => BigInt(Math.round((dollars / usd) * 1e6)) * 10n ** 12n;

  app.get('/admin', (c) => c.html(ADMIN_HTML, 200, { 'X-Robots-Tag': 'noindex, nofollow', 'Cache-Control': 'no-store' }));

  app.get('/admin/state', async (c) => {
    const [owner, pendingOwner, share, pendingBps, pendingAt, paused, keeper, treasury, qOkb, qUsdc, feeOkb, feeUsdc, p0, p1, p2] = await Promise.all([
      client.readContract({ ...L, functionName: 'owner' }),
      client.readContract({ ...L, functionName: 'pendingOwner' }),
      client.readContract({ ...L, functionName: 'currentPlatformShare' }),
      client.readContract({ ...L, functionName: 'pendingShareBps' }),
      client.readContract({ ...L, functionName: 'pendingShareAt' }),
      client.readContract({ ...L, functionName: 'launchesPaused' }),
      client.readContract({ ...L, functionName: 'keeper' }),
      client.readContract({ ...L, functionName: 'treasury' }),
      client.readContract({ ...L, functionName: 'quoteConfig', args: [NATIVE] }),
      client.readContract({ ...L, functionName: 'quoteConfig', args: [d.usdc] }),
      client.readContract({ abi: caissonHookAbi, address: d.hook, functionName: 'platformFees', args: [NATIVE] }),
      client.readContract({ abi: caissonHookAbi, address: d.hook, functionName: 'platformFees', args: [d.usdc] }),
      client.readContract({ abi: caissonBoostAbi, address: d.boost, functionName: 'plans', args: [0] }),
      client.readContract({ abi: caissonBoostAbi, address: d.boost, functionName: 'plans', args: [1] }),
      client.readContract({ abi: caissonBoostAbi, address: d.boost, functionName: 'plans', args: [2] }),
    ]);
    const q = (x: { enabled: boolean; startMcapLow: bigint; startMcapHigh: bigint; maxFirstBuyLow: bigint; maxFirstBuyHigh: bigint }) => ({
      enabled: x.enabled,
      mcapLow: x.startMcapLow.toString(),
      mcapHigh: x.startMcapHigh.toString(),
      firstBuyLow: x.maxFirstBuyLow.toString(),
      firstBuyHigh: x.maxFirstBuyHigh.toString(),
    });
    // three reads per stock or meme coin, all in one call: the public RPCs refuse bursts
    const forToken = (s: StockQuote | MemeQuote, price: unknown) => [
      { ...L, functionName: 'quoteConfig' as const, args: [s.address] as const },
      { abi: caissonHookAbi, address: d.hook, functionName: 'platformFees' as const, args: [s.address] as const },
      price,
    ];
    const reads = (await client.multicall({
      multicallAddress: XLAYER.multicall3,
      allowFailure: true,
      contracts: [
        { abi: slot0Abi, address: XLAYER.okbUsdPool, functionName: 'slot0' as const },
        ...STOCK_QUOTES.flatMap((s) => forToken(s, { abi: slot0Abi, address: s.pool, functionName: 'slot0' as const })),
        ...MEME_QUOTES.flatMap((m) => forToken(m, memePriceRead(m))),
      ] as never,
    })) as { status: string; result?: unknown }[];
    const okbPx = reads[0]!.status === 'success' ? okbFromSqrt((reads[0]!.result as readonly bigint[])[0]!) : 0;
    const row = (s: StockQuote | MemeQuote, i: number, usdOf: (r: readonly unknown[]) => number) => {
      const [cfg, fees, px] = reads.slice(1 + i * 3, 4 + i * 3);
      if (cfg!.status !== 'success' || fees!.status !== 'success') throw new Error(`could not read the settings of ${s.name}`);
      const usd = px!.status === 'success' ? usdOf(px!.result as readonly unknown[]) : 0;
      return { address: s.address, symbol: s.symbol, name: s.name, usd, ...q(cfg!.result as Parameters<typeof q>[0]), platformFees: String(fees!.result) };
    };
    const stocks = STOCK_QUOTES.map((s, i) => row(s, i, (r) => stockUsdFromSqrt(s, r[0] as bigint)));
    const memes = MEME_QUOTES.map((m, i) => row(m, STOCK_QUOTES.length + i, (r) => memeOkb(m, r) * okbPx));
    return c.json({
      network: net,
      chainId: await client.getChainId(),
      contracts: { launcher: d.launcher, hook: d.hook, boost: d.boost },
      owner,
      pendingOwner,
      platformShareBps: share,
      pendingBps: Number(pendingBps),
      pendingAt: Number(pendingAt),
      paused,
      keeper,
      treasury,
      okb: q(qOkb),
      usdc: q(qUsdc),
      stocks,
      memes,
      pairUsd: PAIR_USD,
      platformFees: { okb: feeOkb.toString(), usdc: feeUsdc.toString() },
      plans: [p0, p1, p2].map(([duration, price]) => ({ duration, price: price.toString() })),
      hidden: hiddenList(),
    });
  });

  /** Builds the calldata of one admin action after checking its inputs; the owner's wallet signs and sends it. */
  app.post('/admin/tx', async (c) => {
    let body: { action?: string; args?: unknown[] };
    try {
      body = await c.req.json();
    } catch {
      return c.json({ error: 'send JSON' }, 400);
    }
    const a = body.args ?? [];
    const okbWei = (v: unknown) => {
      const s = String(v ?? '').trim();
      if (!/^\d+(\.\d{1,18})?$/.test(s)) throw new Error(`invalid OKB amount: ${s}`);
      return parseEther(s);
    };
    const tx = (to: Hex, label: string, data: Hex) => c.json({ to, label, data });
    try {
      switch (body.action) {
        case 'setPlatformShare': {
          const bps = Number(a[0]);
          if (!Number.isInteger(bps) || bps < 0 || bps > 2_000) throw new Error('the share must be between 0 and 20%');
          return tx(d.launcher, `CAISSON share ${bps / 100}%`, encodeFunctionData({ abi: caissonLauncherAbi, functionName: 'setPlatformShare', args: [bps] }));
        }
        case 'cancelPlatformShare':
          return tx(d.launcher, 'Cancel scheduled increase', encodeFunctionData({ abi: caissonLauncherAbi, functionName: 'cancelPlatformShare' }));
        case 'setLaunchesPaused':
          return tx(d.launcher, a[0] === true ? 'Pause launches' : 'Resume launches', encodeFunctionData({ abi: caissonLauncherAbi, functionName: 'setLaunchesPaused', args: [a[0] === true] }));
        case 'setQuoteOkb': {
          const [mLow, mHigh, bLow, bHigh] = a.slice(0, 4).map(okbWei) as [bigint, bigint, bigint, bigint];
          if (mLow === 0n || mHigh < mLow) throw new Error('the low market cap must be above 0 and not above the high one');
          if (bLow * 10n > mLow || bHigh * 10n > mHigh) throw new Error('the first-buy limit can be at most 10% of the opening market cap');
          return tx(d.launcher, 'Set OKB', encodeFunctionData({ abi: caissonLauncherAbi, functionName: 'setQuote', args: [NATIVE, true, mLow, mHigh, bLow, bHigh] }));
        }
        case 'setQuoteToken': {
          // args: [stock or meme coin address, on/off]. The dollar values are fixed; the units follow its price right now.
          const s = tokenQuote(String(a[0] ?? ''));
          if (!s) throw new Error('unknown pair token');
          if (a[1] !== true) return tx(d.launcher, `Close pair ${s.name}`, encodeFunctionData({ abi: caissonLauncherAbi, functionName: 'setQuote', args: [s.address, false, 0n, 0n, 0n, 0n] }));
          const usd = await pairUsd(s);
          const u = (dollars: number) => pairUnits(dollars, usd);
          return tx(d.launcher, `Pair ${s.name} (price $${usd >= 1 ? usd.toFixed(2) : usd.toPrecision(4)})`, encodeFunctionData({ abi: caissonLauncherAbi, functionName: 'setQuote', args: [s.address, true, u(PAIR_USD.mcapLow), u(PAIR_USD.mcapHigh), u(PAIR_USD.firstBuyLow), u(PAIR_USD.firstBuyHigh)] }));
        }
        case 'setPlan': {
          const id = Number(a[0]);
          if (![0, 1, 2].includes(id)) throw new Error('unknown plan');
          return tx(d.boost, `Boost price, plan ${id + 1}`, encodeFunctionData({ abi: caissonBoostAbi, functionName: 'setPlan', args: [id, PLAN_DURATIONS[id]!, okbWei(a[1])] }));
        }
        case 'setKeeper':
        case 'setTreasury': {
          const who = String(a[0] ?? '');
          if (!isAddress(who) || who === zeroAddress) throw new Error('invalid address');
          return tx(d.launcher, body.action === 'setKeeper' ? 'Change keeper' : 'Change treasury', encodeFunctionData({ abi: caissonLauncherAbi, functionName: body.action, args: [who] }));
        }
        case 'claimPlatformFees': {
          const token = tokenQuote(String(a[0] ?? ''));
          const usdc = a[0] === 'usdc';
          return tx(d.hook, `Send CAISSON share (${token ? token.symbol : usdc ? 'USDC' : 'OKB'})`, encodeFunctionData({ abi: caissonHookAbi, functionName: 'claimPlatformFees', args: [token ? token.address : usdc ? d.usdc : NATIVE] }));
        }
        case 'acceptLauncher':
          return tx(d.launcher, 'Accept launcher ownership', encodeFunctionData({ abi: caissonLauncherAbi, functionName: 'acceptOwnership' }));
        case 'acceptBoost':
          return tx(d.boost, 'Accept Boost ownership', encodeFunctionData({ abi: caissonBoostAbi, functionName: 'acceptOwnership' }));
        default:
          throw new Error('unknown action');
      }
    } catch (e) {
      return c.json({ error: (e as Error).message }, 400);
    }
  });
}
