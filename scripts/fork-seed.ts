/**
 * LOCAL FORK ONLY. Fills a freshly deployed CAISSON stack with ten hours of example activity so the web has
 * something real to show: coins with images and metadata (through the metadata server), buys and sells through
 * the official Universal Router (the same swap code the web uses: web/src/lib/app/swap.ts), boosts, a creator
 * profile edit, claims and a keeper buyback.
 *
 * Needs: anvil forked ~10 h in the past (see scripts/fork-up.sh), contracts deployed (deployments/fork.json),
 * the metadata server running on :5620. Uses anvil's public test keys; refuses to run against any other RPC.
 */
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { deflateSync } from 'node:zlib';
import { createPublicClient, createWalletClient, defineChain, http, keccak256, encodeAbiParameters, parseAbiParameters, parseEther, parseEventLogs, toHex, type Hex } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { boostAbi, erc20Abi, hookAbi, launcherAbi, NATIVE, permit2Abi, XL } from '../web/src/lib/app/chain';
import { buildSwap, poolKeyOf } from '../web/src/lib/app/swap';
import { profileMessage } from '../shared/profile';
import { caissonLauncherAbi } from '../shared/abi';
import { MEME_QUOTES, memeOkb, memePriceRead, STOCK_QUOTES, stockUsdFromSqrt } from '../shared/quotes';
import { XLAYER } from '../shared/deployments';

const RPC = process.env.CAISSON_FORK_RPC || 'http://127.0.0.1:8546';
const SERVER = process.env.CAISSON_SERVER_URL || 'http://localhost:5620';
if (!/^http:\/\/(127\.0\.0\.1|localhost):/.test(RPC)) throw new Error('fork-seed only runs against a local anvil');

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const d = JSON.parse(readFileSync(join(root, 'contracts', 'deployments', 'fork.json'), 'utf8')) as Record<string, Hex>;
const LAUNCHER = d.launcher!, HOOK = d.hook!, BOOST = d.boost!, USDC = d.usdc!;

// anvil's well-known test keys (public, never hold real value). #4 is the keeper.
const KEYS: Hex[] = [
  '0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80',
  '0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d',
  '0x5de4111afa1a4b94908f83103eb1f1706367c2e68ca870fc3fb9a804cdab365a',
  '0x7c852118294e51e653712a81e05800f419141751be58f605c371e15141b007a6',
  '0x47e179ec197488593b187f80a00eb0da91f1b9d0b13f8733639f19c30a34926a',
  '0x8b3a350cf5c34c9194ca85829a2df0ec3153be0318b5e2d3348e872092edffba',
  '0x92db14e403b83dfe3df233f83dfa3a0d7096f21ca9b0d6d6b8d88b2b4ec1564e',
  '0x4bbbf85ce3377467afe5d46f804f221813b2bb87f24d81f60f1fcdbf7cbf4356',
  '0xdbda1821b80551c9d65939329250298aa3472ba22feea921c0cf5d620ea67b97',
  '0x2a871d0798f97d79848a013d4936a73bf4cc922c825d33c1cf7073dff6d409c6',
];
const KEEPER = 4;
const chain = defineChain({ id: 196, name: 'X Layer fork', nativeCurrency: { name: 'OKB', symbol: 'OKB', decimals: 18 }, rpcUrls: { default: { http: [RPC] } } });
const pub = createPublicClient({ chain, transport: http(RPC), pollingInterval: 100 }); // the fork mines at once; the default waits 4 s per transaction
const accts = KEYS.map((k) => privateKeyToAccount(k));
const wallets = accts.map((account) => createWalletClient({ chain, account, transport: http(RPC) }));
const rpc = (method: string, params: unknown[] = []) => pub.request({ method, params } as never);

// ------------------------------------------------------------------ deterministic randomness
let seed = 0x5eed1234;
const rnd = () => {
  seed |= 0;
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const pick = <T,>(xs: T[]) => xs[Math.floor(rnd() * xs.length)]!;

// ------------------------------------------------------------------ time: every transaction gets its own timestamp
let lastTs = 0;
async function at(ts: number) {
  lastTs = Math.max(Math.floor(ts), lastTs + 1);
  await rpc('evm_setNextBlockTimestamp', [toHex(lastTs)]);
  return lastTs;
}
async function mined(hash: Hex, what: string) {
  const r = await pub.waitForTransactionReceipt({ hash });
  if (r.status !== 'success') throw new Error(`${what} reverted (${hash})`);
  return r;
}

// ------------------------------------------------------------------ images
function crc32(buf: Buffer) {
  let c = ~0;
  for (const b of buf) {
    c ^= b;
    for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
  }
  return ~c >>> 0;
}
/** A small generated picture (two-tone field with rings) for coins that have no artwork file. */
function ringsPng(a: [number, number, number], b: [number, number, number], rings: number) {
  const S = 256;
  const raw = Buffer.alloc(S * (S * 3 + 1));
  for (let y = 0; y < S; y++) {
    raw[y * (S * 3 + 1)] = 0;
    for (let x = 0; x < S; x++) {
      const dx = x - S * 0.5, dy = y - S * 0.58;
      const r = Math.sqrt(dx * dx + dy * dy);
      const band = Math.floor((r / (S * 0.5)) * rings) % 2 === 0;
      const t = Math.min(1, y / S + (band ? 0.0 : 0.55));
      const o = y * (S * 3 + 1) + 1 + x * 3;
      for (let k = 0; k < 3; k++) raw[o + k] = Math.round(a[k]! * (1 - t) + b[k]! * t);
    }
  }
  const chunk = (t: string, data: Buffer) => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    const td = Buffer.concat([Buffer.from(t), data]);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(crc32(td));
    return Buffer.concat([len, td, crc]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(S, 0);
  ihdr.writeUInt32BE(S, 4);
  ihdr.set([8, 2, 0, 0, 0], 8);
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}
async function upload(bytes: Buffer, name: string): Promise<string> {
  const fd = new FormData();
  fd.append('image', new Blob([new Uint8Array(bytes)]), name);
  const r = await fetch(`${SERVER}/upload`, { method: 'POST', body: fd });
  const j = (await r.json()) as { image?: string; error?: string };
  if (!j.image) throw new Error(`upload ${name}: ${j.error}`);
  return j.image;
}
async function metadata(body: Record<string, unknown>): Promise<string> {
  const r = await fetch(`${SERVER}/metadata`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const j = (await r.json()) as { uri?: string; error?: string };
  if (!j.uri) throw new Error(`metadata ${String(body.symbol)}: ${j.error}`);
  return j.uri;
}

// ------------------------------------------------------------------ the cast
type Plan = {
  name: string; symbol: string; art: string | [[number, number, number], [number, number, number], number] | null;
  category: string; description: string; links: Record<string, string>;
  creator: number; usdc: boolean; /** pair with this stock token instead of OKB or USDC */ stock?: 'wNVDAx' | 'wSPCXx' | 'wTSLAx'; /** or with this meme coin */ meme?: '量子猫'; tier: 0 | 1; taxBps: number; dividend: boolean; holderBps: number; burnBps: number; antiSnipe: boolean;
  firstBuy: number; // in quote units (OKB, USDC or the stock token); in dollars for a meme pair, like `size`
  born: number; // 0..1 along the timeline
  trades: number; heat: number; // how many trades, and how buy-heavy (0.5 = flat)
  size: number; // typical trade size in quote units
};
const PLANS: Plan[] = [
  { name: 'Koi Pond', symbol: 'KOI', art: 'koi.jpg', category: 'meme', description: 'The oldest pond on X Layer. Feed the koi, the koi feeds you.', links: { x: 'koipond_xl', website: 'https://koipond.example' }, creator: 1, usdc: false, tier: 1, taxBps: 300, dividend: false, holderBps: 0, burnBps: 0, antiSnipe: true, firstBuy: 1.8, born: 0, trades: 64, heat: 0.76, size: 6.5 },
  { name: 'Neko Division', symbol: 'NEKO', art: 'neko.jpg', category: 'meme', description: 'A cat that shares. Half of every trade tax goes to holders in OKB.', links: { x: 'nekodivision', telegram: 'nekodivision' }, creator: 2, usdc: false, tier: 0, taxBps: 400, dividend: true, holderBps: 5000, burnBps: 2000, antiSnipe: false, firstBuy: 1, born: 0.06, trades: 46, heat: 0.66, size: 1.1 },
  { name: 'Tide Dollar', symbol: 'TIDE', art: 'tide.jpg', category: 'defi', description: 'Priced in USDC. Comes in, goes out, pays its creator either way.', links: { website: 'https://tide.example' }, creator: 3, usdc: true, tier: 1, taxBps: 200, dividend: false, holderBps: 0, burnBps: 0, antiSnipe: false, firstBuy: 120, born: 0.2, trades: 30, heat: 0.6, size: 90 },
  { name: 'Tora', symbol: 'TORA', art: 'tora.jpg', category: 'meme', description: 'Tiger energy, five percent tax, no apologies.', links: { x: 'tora_xl' }, creator: 5, usdc: false, tier: 0, taxBps: 500, dividend: false, holderBps: 0, burnBps: 0, antiSnipe: true, firstBuy: 0.6, born: 0.38, trades: 34, heat: 0.52, size: 0.7 },
  { name: 'Tsuru', symbol: 'TSURU', art: 'tsuru.jpg', category: 'ai', description: 'A thousand cranes. Seventy percent of the tax goes back to holders.', links: { x: 'tsuru_coin', telegram: 'tsuru_coin', website: 'https://tsuru.example' }, creator: 6, usdc: false, tier: 1, taxBps: 300, dividend: true, holderBps: 7000, burnBps: 0, antiSnipe: true, firstBuy: 1.5, born: 0.55, trades: 38, heat: 0.7, size: 1.6 },
  { name: 'Harbor Yield', symbol: 'HYLD', art: [[24, 60, 110], [200, 242, 76], 7], category: 'defi', description: 'A USDC dividend coin: holders are paid in dollars.', links: { website: 'https://harboryield.example' }, creator: 7, usdc: true, tier: 0, taxBps: 300, dividend: true, holderBps: 6000, burnBps: 1000, antiSnipe: false, firstBuy: 60, born: 0.68, trades: 18, heat: 0.58, size: 55 },
  { name: 'Plain Coin', symbol: 'PLAIN', art: null, category: 'other', description: '', links: {}, creator: 8, usdc: false, tier: 0, taxBps: 100, dividend: false, holderBps: 0, burnBps: 0, antiSnipe: false, firstBuy: 0, born: 0.8, trades: 9, heat: 0.45, size: 0.25 },
  { name: 'Okami Run', symbol: 'OKAMI', art: [[238, 115, 40], [28, 22, 19], 11], category: 'meme', description: 'Launched this hour. Wolves run in packs.', links: { x: 'okamirun' }, creator: 9, usdc: false, tier: 0, taxBps: 200, dividend: false, holderBps: 0, burnBps: 0, antiSnipe: true, firstBuy: 0.4, born: 0.955, trades: 11, heat: 0.8, size: 0.22 },
  // paired with stock tokens (the owner allows them first, see enableStocks): sizes are in the stock token
  { name: 'GPU Cat', symbol: 'GPUCAT', art: [[118, 185, 0], [18, 22, 16], 9], category: 'meme', description: 'Paired with NVIDIA. Every trade pays the creator in wNVDAx.', links: { x: 'gpucat_xl' }, creator: 2, usdc: false, stock: 'wNVDAx', tier: 0, taxBps: 300, dividend: false, holderBps: 0, burnBps: 0, antiSnipe: true, firstBuy: 0.4, born: 0.3, trades: 30, heat: 0.72, size: 0.45 },
  { name: 'Mars Dog', symbol: 'MARSDOG', art: [[214, 84, 46], [22, 18, 30], 6], category: 'meme', description: 'A dividend coin paired with SpaceX: holders are paid in wSPCXx.', links: { x: 'marsdog_xl', telegram: 'marsdog_xl' }, creator: 5, usdc: false, stock: 'wSPCXx', tier: 1, taxBps: 400, dividend: true, holderBps: 6000, burnBps: 1000, antiSnipe: false, firstBuy: 0.6, born: 0.62, trades: 24, heat: 0.68, size: 0.35 },
  { name: 'Giga Frog', symbol: 'GIGA', art: [[232, 33, 39], [240, 240, 240], 8], category: 'meme', description: 'Paired with Tesla. Launched this evening.', links: {}, creator: 7, usdc: false, stock: 'wTSLAx', tier: 0, taxBps: 200, dividend: false, holderBps: 0, burnBps: 0, antiSnipe: false, firstBuy: 0.1, born: 0.9, trades: 12, heat: 0.75, size: 0.12 },
  // paired with meme coins (see enableMemes): sizes are in dollars
  { name: 'Nine Lives', symbol: 'NINE', art: [[28, 22, 19], [255, 122, 26], 8], category: 'meme', description: 'Paired with 量子猫. Every trade buys or sells a little of it.', links: { x: 'ninelives_xl' }, creator: 1, usdc: false, meme: '量子猫', tier: 0, taxBps: 300, dividend: false, holderBps: 0, burnBps: 0, antiSnipe: false, firstBuy: 40, born: 0.3, trades: 26, heat: 0.66, size: 45 },
  { name: 'Box Theory', symbol: 'BOXCAT', art: [[255, 214, 170], [120, 64, 20], 6], category: 'meme', description: 'A dividend coin paired with 量子猫: holders are paid in 量子猫.', links: {}, creator: 6, usdc: false, meme: '量子猫', tier: 1, taxBps: 400, dividend: true, holderBps: 6000, burnBps: 2000, antiSnipe: true, firstBuy: 30, born: 0.45, trades: 18, heat: 0.62, size: 40 },
  { name: 'First Light', symbol: 'DAWN', art: [[255, 184, 94], [75, 81, 88], 5], category: 'ai', description: 'Minutes old.', links: {}, creator: 3, usdc: false, tier: 1, taxBps: 300, dividend: true, holderBps: 4000, burnBps: 3000, antiSnipe: false, firstBuy: 0.9, born: 0.992, trades: 3, heat: 0.9, size: 0.3 },
];

const MAX160 = (1n << 160n) - 1n;
const MAX48 = 281474976710655; // uint48 max: never expires
const approved = new Set<string>();
/** One-time ERC-20 -> Permit2 -> Universal Router allowance for (account, token). */
async function ensureAllowance(who: number, token: Hex) {
  const k = `${who}:${token}`;
  if (approved.has(k)) return;
  approved.add(k);
  await at(lastTs + 1);
  await mined(await wallets[who]!.writeContract({ abi: erc20Abi, address: token, functionName: 'approve', args: [XL.permit2 as Hex, (1n << 256n) - 1n] }), 'approve');
  await at(lastTs + 1);
  await mined(await wallets[who]!.writeContract({ abi: permit2Abi, address: XL.permit2 as Hex, functionName: 'approve', args: [token, XL.universalRouter as Hex, MAX160, MAX48] }), 'permit2 approve');
}

/** Gives a test account Circle USDC by writing its balance slot (FiatToken keeps balances in mapping slot 9). */
async function fundUsdc(who: Hex, amount: bigint) {
  const slot = keccak256(encodeAbiParameters(parseAbiParameters('address, uint256'), [who, 9n]));
  await rpc('anvil_setStorageAt', [USDC, slot, toHex(amount, { size: 32 })]);
  const bal = await pub.readContract({ abi: erc20Abi, address: USDC, functionName: 'balanceOf', args: [who] });
  if (bal !== amount) throw new Error('USDC balance slot is not 9 on this fork; cannot fund test accounts');
}

const slot0Abi = [{ type: 'function', name: 'slot0', stateMutability: 'view', inputs: [], outputs: [{ type: 'uint160' }, { type: 'int24' }, { type: 'uint16' }, { type: 'uint16' }, { type: 'uint16' }, { type: 'uint8' }, { type: 'bool' }] }] as const;
const transferAbi = [{ type: 'function', name: 'transfer', stateMutability: 'nonpayable', inputs: [{ type: 'address' }, { type: 'uint256' }], outputs: [{ type: 'bool' }] }] as const;
/** Dollars per whole stock token on this fork. */
const stockPx = new Map<string, number>();
/**
 * What the owner does on mainnet from the admin page: allow each stock token as a pair, at the dollar values of
 * the USDC pair (market cap $3,000 / $5,000, first buy up to $85 / $153). Then every test account gets some of
 * each stock token, moved out of the token's own pool on this fork only.
 */
async function enableStocks(fund: { address: Hex }[] = accts) {
  for (const s of STOCK_QUOTES) {
    const cfg = await pub.readContract({ abi: caissonLauncherAbi, address: LAUNCHER, functionName: 'quoteConfig', args: [s.address] });
    const [sqrtP] = await pub.readContract({ abi: slot0Abi, address: s.pool, functionName: 'slot0' });
    const usd = stockUsdFromSqrt(s, sqrtP);
    if (!(usd > 0)) throw new Error(`no price for ${s.symbol} on this fork`);
    stockPx.set(s.symbol, usd);
    const u = (dollars: number) => BigInt(Math.round((dollars / usd) * 1e6)) * 10n ** 12n;
    await at(lastTs + 1);
    if (!cfg.enabled) await mined(await wallets[0]!.writeContract({ abi: caissonLauncherAbi, address: LAUNCHER, functionName: 'setQuote', args: [s.address, true, u(3_000), u(5_000), u(85), u(153)] }), `allow ${s.symbol}`);
    const poor: { address: Hex }[] = [];
    for (const a of fund) if ((await pub.readContract({ abi: erc20Abi, address: s.address, functionName: 'balanceOf', args: [a.address] })) === 0n) poor.push(a);
    if (!poor.length) continue;
    await rpc('anvil_impersonateAccount', [s.pool]);
    await rpc('anvil_setBalance', [s.pool, toHex(parseEther('1'))]);
    const pool = createWalletClient({ chain, account: s.pool as Hex, transport: http(RPC) });
    for (const a of poor) {
      await at(lastTs + 1);
      await mined(await pool.writeContract({ abi: transferAbi, address: s.address, functionName: 'transfer', args: [a.address, u(1_500)] }), `fund ${s.symbol}`);
    }
    await rpc('anvil_stopImpersonatingAccount', [s.pool]);
    console.log(`stock pair ${s.symbol} allowed at $${usd.toFixed(2)}`);
  }
}

/** The same for the meme coins. The test accounts get theirs out of the PoolManager (a v2 pair must keep its reserves). */
async function enableMemes() {
  const [s] = await pub.readContract({ abi: slot0Abi, address: XLAYER.okbUsdPool, functionName: 'slot0' });
  const okb = 1e12 / (Number(s) / 2 ** 96) ** 2;
  const from = XLAYER.poolManager;
  await rpc('anvil_impersonateAccount', [from]);
  const manager = createWalletClient({ chain, account: from, transport: http(RPC) });
  for (const m of MEME_QUOTES) {
    const usd = memeOkb(m, (await pub.readContract(memePriceRead(m) as never)) as readonly unknown[]) * okb;
    if (!(usd > 0)) throw new Error(`no price for ${m.symbol} on this fork`);
    stockPx.set(m.symbol, usd);
    const u = (dollars: number) => BigInt(Math.round((dollars / usd) * 1e6)) * 10n ** 12n;
    await at(lastTs + 1);
    await mined(await wallets[0]!.writeContract({ abi: caissonLauncherAbi, address: LAUNCHER, functionName: 'setQuote', args: [m.address, true, u(3_000), u(5_000), u(85), u(153)] }), `allow ${m.symbol}`);
    for (const a of accts) {
      await at(lastTs + 1);
      // the manager's own OKB pays the gas: its balance is left as it is, the pools count on it
      await mined(await manager.writeContract({ abi: transferAbi, address: m.address, functionName: 'transfer', args: [a.address, u(900)] }), `fund ${m.symbol}`);
    }
    console.log(`meme pair ${m.symbol} allowed at $${usd.toPrecision(4)}`);
  }
  await rpc('anvil_stopImpersonatingAccount', [from]);
}

/** One small sample coin for every allowed stock that PLANS does not cover, so each pair can be seen and tested. */
const STOCK_SAMPLES: Record<string, [name: string, symbol: string, a: [number, number, number], b: [number, number, number]]> = {
  wAAPLx: ['Orchard Worm', 'ORCHARD', [120, 190, 90], [240, 240, 235]],
  wMSFTx: ['Paper Clip', 'CLIP', [0, 120, 212], [245, 200, 60]],
  wMETAx: ['Mole Meta', 'MOLE', [20, 100, 240], [225, 232, 245]],
  wGMEx: ['Diamond Paw', 'DPAW', [225, 40, 45], [30, 28, 30]],
  wSPYx: ['Index Ox', 'INDOX', [40, 60, 120], [220, 225, 240]],
  wQQQx: ['Tech Toad', 'TTOAD', [0, 150, 160], [16, 40, 48]],
  wTCENTx: ['Penguin Pal', 'PENG', [30, 120, 220], [250, 250, 250]],
  wXIAOx: ['Rice Phone', 'RICE', [255, 105, 0], [250, 240, 225]],
  wPOPMTx: ['Toy Goblin', 'TOYGOB', [210, 40, 60], [255, 225, 150]],
};
async function stockSamples() {
  for (const s of STOCK_QUOTES) {
    const x = STOCK_SAMPLES[s.symbol];
    if (!x) continue;
    const have = (await (await fetch(`${process.env.CAISSON_INDEXER || 'http://localhost:5610'}/coins?quote=stock&limit=100`)).json()) as { symbol: string }[];
    if (have.some((c) => c.symbol === x[1])) continue;
    const cfg = await pub.readContract({ abi: caissonLauncherAbi, address: LAUNCHER, functionName: 'quoteConfig', args: [s.address] });
    if (!cfg.enabled) throw new Error(`${s.symbol} is not allowed yet: run --stocks first`);
    const image = await upload(ringsPng(x[2], x[3], 8), `${x[1]}.png`);
    const uri = await metadata({ name: x[0], symbol: x[1], description: `Paired with ${s.name}.`, category: 'meme', image, links: {} });
    const firstBuy = cfg.maxFirstBuyLow / 2n;
    await at(lastTs + 1);
    await mined(await wallets[4]!.writeContract({ abi: erc20Abi, address: s.address, functionName: 'approve', args: [LAUNCHER, firstBuy] }), 'approve launcher');
    await at(lastTs + 1);
    const r = await mined(await wallets[4]!.writeContract({ abi: launcherAbi, address: LAUNCHER, functionName: 'launch', args: [{ name: x[0], symbol: x[1], metadataURI: uri, quote: s.address, tier: 0, taxBps: 200, dividend: false, holderBps: 0, burnBps: 0, antiSnipe: false, firstBuy }] }), `launch ${x[1]}`);
    const [log] = parseEventLogs({ abi: launcherAbi, eventName: 'Launched', logs: r.logs });
    console.log(`launched ${x[1]} (${s.symbol}) ${log!.args.token}`);
  }
}

async function main() {
  if ((await pub.getChainId()) !== 196) throw new Error('expected the X Layer fork (chain 196)');
  const head = await pub.getBlock();
  lastTs = Number(head.timestamp);
  // `fork-seed.ts --stocks`: on a fork that is already seeded, only allow the stock pairs that are still
  // off and launch one sample coin for each stock that has none (needs the indexer)
  if (process.argv.includes('--stocks')) {
    lastTs = Math.max(lastTs, Math.floor(Date.now() / 1000));
    await enableStocks([accts[4]!, accts[6]!]); // the sample creator and the web's test wallet
    return stockSamples();
  }
  const realNow = Math.floor(Date.now() / 1000);
  const t0 = lastTs + 30;
  const tEnd = Math.max(realNow - 90, t0 + 3600);
  const span = tEnd - t0;
  console.log(`timeline: ${((span / 3600) | 0)} h ${(((span % 3600) / 60) | 0)} min, ending ${realNow - tEnd}s before now`);

  // Some of anvil's well-known accounts carry an EIP-7702 delegation on real X Layer; on the fork they are plain wallets.
  for (const a of accts) await rpc('anvil_setCode', [a.address, '0x']);
  for (const a of accts) await rpc('anvil_setBalance', [a.address, toHex(parseEther('5000'))]);
  for (const a of accts) await fundUsdc(a.address, 250_000n * 10n ** 6n);
  await enableStocks();
  await enableMemes();

  // ---- artwork + metadata
  const coins: (Plan & { token: Hex; quote: Hex; uri: string; launchedAt: number })[] = [];
  const events: { ts: number; run: () => Promise<void> }[] = [];
  for (const p of PLANS) {
    let image = '';
    if (typeof p.art === 'string') image = await upload(readFileSync(join(root, 'web', 'public', 'assets', 'coins', p.art)), p.art);
    else if (p.art) image = await upload(ringsPng(p.art[0], p.art[1], p.art[2]), `${p.symbol}.png`);
    const uri = image ? await metadata({ name: p.name, symbol: p.symbol, description: p.description, category: p.category, image, links: p.links }) : '';
    const stock = p.stock ? STOCK_QUOTES.find((x) => x.symbol === p.stock)! : null;
    const meme = p.meme ? MEME_QUOTES.find((x) => x.symbol === p.meme)! : null;
    const quote = (stock ? stock.address : meme ? meme.address : p.usdc ? USDC : NATIVE) as Hex;
    const erc20 = quote !== NATIVE;
    const dec = p.usdc ? 6 : 18;
    const per = meme ? 1 / stockPx.get(meme.symbol)! : 1; // a meme pair's sizes are written in dollars
    const units = (x: number) => BigInt(Math.round(x * per * 1e6)) * 10n ** BigInt(dec - 6);
    const launchedAt = t0 + Math.floor(span * p.born);
    const coin = { ...p, token: '0x' as Hex, quote, uri, launchedAt };
    coins.push(coin);

    events.push({
      ts: launchedAt,
      run: async () => {
        const firstBuy = units(p.firstBuy);
        if (erc20 && firstBuy > 0n) {
          await at(launchedAt - 1);
          await mined(await wallets[p.creator]!.writeContract({ abi: erc20Abi, address: quote, functionName: 'approve', args: [LAUNCHER, firstBuy] }), 'approve launcher');
        }
        await at(launchedAt);
        const hash = await wallets[p.creator]!.writeContract({
          abi: launcherAbi,
          address: LAUNCHER,
          functionName: 'launch',
          args: [{ name: p.name, symbol: p.symbol, metadataURI: uri, quote, tier: p.tier, taxBps: p.taxBps, dividend: p.dividend, holderBps: p.holderBps, burnBps: p.burnBps, antiSnipe: p.antiSnipe, firstBuy }],
          value: erc20 ? 0n : firstBuy,
        });
        const r = await mined(hash, `launch ${p.symbol}`);
        const [log] = parseEventLogs({ abi: launcherAbi, eventName: 'Launched', logs: r.logs });
        coin.token = log!.args.token;
        console.log(`launched ${p.symbol} ${coin.token}`);
      },
    });

    // trades: denser right after launch, a random walk afterwards
    const window = tEnd - launchedAt;
    for (let i = 0; i < p.trades; i++) {
      const frac = Math.pow(rnd(), 1.6); // more activity early in a coin's life
      const ts = launchedAt + 20 + Math.floor(frac * (window - 30));
      const early = ts - launchedAt < 150;
      events.push({
        ts,
        run: async () => {
          const traders = [0, 1, 2, 3, 5, 6, 7, 8, 9];
          const who = pick(traders);
          const key = poolKeyOf(coin.token, quote, HOOK);
          const bal = await pub.readContract({ abi: erc20Abi, address: coin.token, functionName: 'balanceOf', args: [accts[who]!.address] });
          const wantBuy = rnd() < p.heat || bal === 0n;
          let amountIn: bigint;
          if (wantBuy) {
            // anti-sniper coins: stay well under 1% of supply per transaction in the first two minutes
            const cap = early && p.antiSnipe ? 0.2 * (p.tier ? 0.59 : 0.35) * (stock ? 85 / stockPx.get(stock.symbol)! : p.usdc || meme ? 85 : 1) : Infinity;
            amountIn = units(Math.min(cap, p.size * (0.25 + rnd() * 1.9)));
            if (erc20) await ensureAllowance(who, quote);
          } else {
            amountIn = (bal * BigInt(15 + Math.floor(rnd() * 60))) / 100n;
            await ensureAllowance(who, coin.token);
          }
          const stamp = await at(ts);
          const tx = buildSwap({ key, quote, isBuy: wantBuy, amountIn, minOut: 0n, deadline: BigInt(stamp + 600) });
          await mined(await wallets[who]!.sendTransaction({ to: tx.to, data: tx.data, value: tx.value }), `${wantBuy ? 'buy' : 'sell'} ${p.symbol}`);
        },
      });
    }
  }

  // ---- side events
  const coinBy = (s: string) => coins.find((c) => c.symbol === s)!;
  const sideAt = (frac: number, run: () => Promise<void>) => events.push({ ts: t0 + Math.floor(span * frac), run });
  sideAt(0.5, async () => {
    await at(lastTs + 1);
    await mined(await wallets[1]!.writeContract({ abi: hookAbi, address: HOOK, functionName: 'claimCreatorFees', args: [coinBy('KOI').token] }), 'creator claim');
  });
  sideAt(0.7, async () => {
    const c = coinBy('NEKO');
    const reserve = await pub.readContract({ abi: hookAbi, address: HOOK, functionName: 'burnReserve', args: [c.token] });
    if (reserve === 0n) return;
    await at(lastTs + 1);
    await mined(await wallets[KEEPER]!.writeContract({ abi: hookAbi, address: HOOK, functionName: 'buybackAndBurn', args: [c.token, reserve, 0n] }), 'buyback');
  });
  sideAt(0.82, async () => {
    for (const who of [0, 3, 6]) {
      await at(lastTs + 1);
      await mined(await wallets[who]!.writeContract({ abi: hookAbi, address: HOOK, functionName: 'claimDividends', args: [coinBy('NEKO').token] }), 'dividend claim');
    }
  });
  // boosts that are still running at the end: a 24 h one and a 6 h one bought late, a 1 h one in the last minutes
  const price = async (plan: number) => (await pub.readContract({ abi: boostAbi, address: BOOST, functionName: 'plans', args: [plan] }))[1];
  const boostAt = (frac: number, sym: string, plan: number, who: number) =>
    sideAt(frac, async () => {
      await at(lastTs + 1);
      await mined(await wallets[who]!.writeContract({ abi: boostAbi, address: BOOST, functionName: 'boost', args: [coinBy(sym).token, plan], value: await price(plan) }), 'boost');
    });
  boostAt(0.6, 'KOI', 2, 1);
  boostAt(0.9, 'TSURU', 1, 6);
  boostAt(0.985, 'OKAMI', 0, 9);

  events.sort((a, b) => a.ts - b.ts);
  let done = 0;
  for (const e of events) {
    await e.run();
    if (++done % 40 === 0) console.log(`  ${done}/${events.length} events`);
  }

  // ---- a creator edits the coin profile (signed, checked by the server against the chain)
  const tsuru = coinBy('TSURU');
  const profile = { links: { x: 'https://x.com/tsuru_coin', telegram: 'https://t.me/tsuru_coin', website: 'https://tsuru.example/' }, description: 'A thousand cranes. Seventy percent of the tax goes back to holders. Now with a Telegram.', timestamp: Math.floor(Date.now() / 1000) };
  const signature = await accts[tsuru.creator]!.signMessage({ message: profileMessage(tsuru.token, profile) });
  const pr = await fetch(`${SERVER}/profile/${tsuru.token}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...profile, signature }) });
  console.log('profile edit:', pr.status);

  // ---- close the timeline at (about) the real time, then let anvil's clock run on from there
  await at(Math.max(lastTs + 1, Math.floor(Date.now() / 1000) - 5));
  await rpc('evm_mine');
  const end = await pub.getBlock();
  console.log(`done: ${coins.length} coins, ${events.length} events; chain time is ${Math.floor(Date.now() / 1000) - Number(end.timestamp)}s behind the wall clock`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
