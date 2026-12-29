/**
 * Deploy page for the owner: `npm run deploy:page` (mainnet) or `npm run deploy:test` (local fork).
 *
 * Runs on this computer only (127.0.0.1). It prepares the same transactions as contracts/script/DeployCaisson.s.sol,
 * the owner signs each one in their own wallet, and every step counts as done only after the result was read back from
 * the chain (address, code, owner, treasury, settings). No key ever reaches this program. When all steps are done it
 * writes contracts/deployments/196.json, the file the indexer, server and web read.
 */
import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createPublicClient, encodeAbiParameters, encodeDeployData, encodeFunctionData, getAddress, getContractAddress, getCreate2Address, http, isAddress, keccak256, parseEther, toHex, type Abi, type Hex } from 'viem';
import { FORK_RPC, NATIVE, XLAYER } from '../shared/deployments';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const TEST = process.argv.includes('--test');
const PORT = Number(process.env.PORT || (TEST ? 5641 : 5640));
const RPC = TEST ? FORK_RPC : process.env.CAISSON_RPC || XLAYER.rpc;
const dir = join(root, 'contracts', 'deployments');
const OUT = join(dir, TEST ? 'deploy-test.json' : '196.json');
const PROGRESS = join(dir, TEST ? 'deploy-test.progress.json' : '196.progress.json');
const HTML = join(root, 'scripts', 'deploy-page.html');

const CREATE2: Hex = '0x4e59b44847b379578588920cA78FbF26c0B4956C';
const pm = XLAYER.poolManager as Hex;
const usdc = XLAYER.usdc as Hex;
/** beforeInitialize, beforeSwap, afterSwap and the two "returns delta" flags: same as HOOK_FLAGS in the script. */
const HOOK_FLAGS = (1n << 13n) | (1n << 7n) | (1n << 6n) | (1n << 3n) | (1n << 2n);

/** Owner decisions of 2026-12-28; must stay equal to DeployCaisson.s.sol. */
const QUOTES = {
  okb: [NATIVE, true, parseEther('35'), parseEther('59'), parseEther('1'), parseEther('1.8')],
  usdc: [usdc, true, 3_000_000_000n, 5_000_000_000n, 85_000_000n, 153_000_000n],
} as const;
const PLANS = [
  { duration: 3600, price: parseEther('0.1') },
  { duration: 21600, price: parseEther('0.4') },
  { duration: 86400, price: parseEther('1') },
];

type Artifact = { abi: Abi; bytecode: { object: Hex }; deployedBytecode: { object: Hex; immutableReferences?: Record<string, { start: number; length: number }[]> } };
const art = (n: string) => JSON.parse(readFileSync(join(root, 'contracts', 'out', `${n}.sol`, `${n}.json`), 'utf8')) as Artifact;
const A = { launcher: art('CaissonLauncher'), hook: art('CaissonHook'), boost: art('CaissonBoost'), tokenDeployer: art('CaissonTokenDeployer') };

const pub = createPublicClient({ transport: http(RPC, { timeout: 15_000, retryCount: 2 }) });

type StepId = 'launcher' | 'hook' | 'init' | 'okb' | 'usdc' | 'boost' | 'keeper';
type Sent = { hash: Hex; at: number };
type Progress = {
  owner?: Hex;
  treasury?: Hex;
  keeper?: Hex | null;
  launcher?: Hex;
  hook?: Hex;
  salt?: Hex;
  boost?: Hex;
  startBlock?: number;
  sent: Partial<Record<StepId, Sent>>;
};
let p: Progress = existsSync(PROGRESS) ? (JSON.parse(readFileSync(PROGRESS, 'utf8')) as Progress) : { sent: {} };
const put = (file: string, v: unknown) => {
  writeFileSync(`${file}.tmp`, JSON.stringify(v, null, 2) + '\n');
  renameSync(`${file}.tmp`, file);
};
const save = () => put(PROGRESS, p);

const same = (a?: string | null, b?: string | null) => !!a && !!b && a.toLowerCase() === b.toLowerCase();
const codeAt = async (a?: Hex) => (a ? ((await pub.getCode({ address: a })) ?? '0x') : '0x');
const read = <T>(abi: Abi, address: Hex, functionName: string, args: unknown[] = []) => pub.readContract({ abi, address, functionName, args } as never) as Promise<T>;

/** The code on chain is the code we built, apart from the values fixed in the constructor (immutables). */
function sameCode(onchain: Hex, a: Artifact) {
  const x = Buffer.from(onchain.slice(2), 'hex');
  const y = Buffer.from(a.deployedBytecode.object.slice(2), 'hex');
  if (!x.length || x.length !== y.length) return false;
  for (const refs of Object.values(a.deployedBytecode.immutableReferences ?? {})) for (const r of refs) { x.fill(0, r.start, r.start + r.length); y.fill(0, r.start, r.start + r.length); }
  return x.equals(y);
}

const launcherData = () => encodeDeployData({ abi: A.launcher.abi, bytecode: A.launcher.bytecode.object, args: [pm, p.owner!, p.treasury!] });
const boostData = () => encodeDeployData({ abi: A.boost.abi, bytecode: A.boost.bytecode.object, args: [p.launcher!, p.owner!, PLANS] });
const hookInit = () => (A.hook.bytecode.object + encodeAbiParameters([{ type: 'address' }, { type: 'address' }], [pm, p.launcher!]).slice(2)) as Hex;

function mineHook() {
  if (p.hook && p.salt) return;
  const initHash = keccak256(hookInit());
  for (let i = 0; i < 400_000; i++) {
    const salt = toHex(i, { size: 32 });
    const a = getCreate2Address({ from: CREATE2, salt, bytecodeHash: initHash });
    if ((BigInt(a) & 0x3fffn) === HOOK_FLAGS) {
      p.salt = salt;
      p.hook = a;
      save();
      return;
    }
  }
  throw new Error('no salt found');
}

const steps = (): StepId[] => ['launcher', 'hook', 'init', 'okb', 'usdc', 'boost', ...(p.keeper ? (['keeper'] as const) : [])];

function txOf(id: StepId): { to?: Hex; data: Hex } {
  const L = A.launcher.abi;
  const call = (functionName: string, args: readonly unknown[]) => ({ to: p.launcher!, data: encodeFunctionData({ abi: L, functionName, args: args as unknown[] }) });
  switch (id) {
    case 'launcher': return { data: launcherData() };
    case 'hook': mineHook(); return { to: CREATE2, data: (p.salt! + hookInit().slice(2)) as Hex };
    case 'init': return call('initialize', [p.hook!]);
    case 'okb': return call('setQuote', QUOTES.okb);
    case 'usdc': return call('setQuote', QUOTES.usdc);
    case 'boost': return { data: boostData() };
    case 'keeper': return call('setKeeper', [p.keeper!]);
  }
}

/** Reads the result of a step from the chain. Throws a plain sentence when something is there but wrong. */
async function verified(id: StepId): Promise<boolean> {
  const L = A.launcher.abi;
  switch (id) {
    case 'launcher': {
      const code = await codeAt(p.launcher);
      if (code === '0x') return false;
      const [owner, treasury, poolManager, deployer] = await Promise.all([read<Hex>(L, p.launcher!, 'owner'), read<Hex>(L, p.launcher!, 'treasury'), read<Hex>(L, p.launcher!, 'poolManager'), read<Hex>(L, p.launcher!, 'tokenDeployer')]);
      if (!sameCode(code, A.launcher) || !sameCode(await codeAt(deployer), A.tokenDeployer)) throw new Error('Kode kontrak utama di jaringan tidak sama dengan yang sudah diuji.');
      if (!same(owner, p.owner) || !same(treasury, p.treasury) || !same(poolManager, pm)) throw new Error('Pemilik atau dompet kas di kontrak utama tidak cocok dengan isian.');
      return true;
    }
    case 'hook': {
      if (!p.hook) return false;
      const code = await codeAt(p.hook);
      if (code === '0x') return false;
      if (!sameCode(code, A.hook) || !same(await read<Hex>(A.hook.abi, p.hook, 'launcher'), p.launcher)) throw new Error('Kontrak trading di jaringan tidak sama dengan yang sudah diuji.');
      return true;
    }
    case 'init':
      return same(await read<Hex>(L, p.launcher!, 'hook'), p.hook);
    case 'okb':
    case 'usdc': {
      const want = QUOTES[id];
      const q = Object.values(await read<Record<string, unknown>>(L, p.launcher!, 'quoteConfig', [want[0]]));
      return want.slice(1).every((v) => q.some((x) => String(x) === String(v)));
    }
    case 'boost': {
      const code = await codeAt(p.boost);
      if (code === '0x') return false;
      const B = A.boost.abi;
      const [owner, launcher, ...plans] = await Promise.all([read<Hex>(B, p.boost!, 'owner'), read<Hex>(B, p.boost!, 'launcher'), ...PLANS.map((_, i) => read<[number, bigint]>(B, p.boost!, 'plans', [i]))]);
      if (!sameCode(code, A.boost) || !same(owner, p.owner) || !same(launcher, p.launcher)) throw new Error('Kontrak Boost di jaringan tidak sama dengan yang sudah diuji.');
      if (!plans.every((x, i) => Number(x[0]) === PLANS[i].duration && x[1] === PLANS[i].price)) throw new Error('Harga Boost di jaringan tidak cocok.');
      return true;
    }
    case 'keeper':
      return same(await read<Hex>(L, p.launcher!, 'keeper'), p.keeper);
  }
}

/** Contract addresses follow from sender + nonce, so they stay right even when a wallet speeds a transaction up. */
async function resolveCreated(id: 'launcher' | 'boost') {
  const s = p.sent[id];
  if (!s || p[id]) return;
  const tx = await pub.getTransaction({ hash: s.hash }).catch(() => null);
  if (!tx) return;
  if (!same(tx.from, p.owner) || tx.to || tx.input.toLowerCase() !== txOf(id).data.toLowerCase()) {
    delete p.sent[id];
    save();
    throw new Error('Transaksi yang dikirim bukan yang disiapkan halaman ini. Ulangi langkahnya.');
  }
  p[id] = getContractAddress({ from: p.owner!, nonce: BigInt(tx.nonce) });
  save();
}

const done = new Set<StepId>();
async function status() {
  const list = steps();
  const out: { id: StepId; state: 'done' | 'now' | 'sent' | 'wait'; hash?: Hex; slow?: boolean }[] = [];
  let error: string | null = null;
  let open = !!(p.owner && p.treasury);
  for (const id of list) {
    const s = p.sent[id];
    if (!open) { out.push({ id, state: 'wait' }); continue; }
    try {
      if (id === 'launcher' || id === 'boost') await resolveCreated(id);
      if (!done.has(id) && (await verified(id))) done.add(id);
      if (!done.has(id) && s) {
        const r = await pub.getTransactionReceipt({ hash: s.hash }).catch(() => null);
        if (r?.status === 'reverted') {
          delete p.sent[id];
          if (id === 'launcher' || id === 'boost') delete p[id];
          save();
          error = 'Transaksi terakhir gagal di jaringan. Tidak ada yang berubah; langkah ini boleh diulang.';
        }
      }
    } catch (e) {
      error = e instanceof Error ? e.message.split('\n')[0] : String(e);
    }
    if (done.has(id)) out.push({ id, state: 'done', hash: s?.hash });
    else {
      out.push(p.sent[id] ? { id, state: 'sent', hash: p.sent[id]!.hash, slow: Date.now() - p.sent[id]!.at > 120_000 } : { id, state: 'now' });
      open = false;
    }
  }
  const finished = list.every((id) => done.has(id)) && !!p.owner;
  if (finished && !existsSync(OUT)) {
    const receipt = p.sent.launcher ? await pub.getTransactionReceipt({ hash: p.sent.launcher.hash }).catch(() => null) : null;
    put(OUT, {
      boost: p.boost, chainId: 196, hook: p.hook, keeper: p.keeper ?? NATIVE, launcher: p.launcher, owner: p.owner, poolManager: pm,
      startBlock: receipt ? Number(receipt.blockNumber) : p.startBlock, tokenDeployer: await read<Hex>(A.launcher.abi, p.launcher!, 'tokenDeployer'), treasury: p.treasury, usdc,
    });
    console.log(`finished: wrote ${OUT}`);
  }
  return { steps: out, error, finished };
}

let pre: { at: number; value: Record<string, unknown> } | null = null;
/** Everything the deployment leans on, read from the chain before anything is signed. */
async function preflight() {
  if (pre && Date.now() - pre.at < 60_000) return pre.value;
  const dummy: Hex = '0x00000000000000000000000000000000000a11ce';
  const [chainId, block, gasPrice, pmCode, c2Code, usdcCode, gas] = await Promise.all([
    pub.getChainId(), pub.getBlockNumber(), pub.getGasPrice(), codeAt(pm), codeAt(CREATE2), codeAt(usdc),
    pub.estimateGas({ account: dummy, data: encodeDeployData({ abi: A.launcher.abi, bytecode: A.launcher.bytecode.object, args: [pm, dummy, dummy] }) }),
  ]);
  const value = {
    ok: chainId === 196 && pmCode !== '0x' && c2Code !== '0x' && usdcCode !== '0x',
    chainId, block: Number(block),
    // launcher is about 55% of the total; leave room for the other steps and a higher gas price
    needWei: ((gas * 5n) / 2n * gasPrice * 3n).toString(),
  };
  pre = { at: Date.now(), value };
  return value;
}

async function body(req: IncomingMessage) {
  let s = '';
  for await (const c of req) { s += c; if (s.length > 200_000) throw new Error('too large'); }
  return JSON.parse(s || '{}') as Record<string, string>;
}
class Said extends Error {}
const say = (m: string): never => { throw new Said(m); };

let queue: Promise<unknown> = Promise.resolve();
const alone = <T>(f: () => Promise<T>) => { const r = queue.then(f, f); queue = r.catch(() => {}); return r; };

async function handle(req: IncomingMessage, res: ServerResponse) {
  const json = (v: unknown, code = 200) => { res.writeHead(code, { 'content-type': 'application/json', 'cache-control': 'no-store' }); res.end(JSON.stringify(v, (_, x) => (typeof x === 'bigint' ? x.toString() : x))); };
  // This computer only: another website must not be able to talk to this page's server.
  const hosts = [`localhost:${PORT}`, `127.0.0.1:${PORT}`];
  if (!hosts.includes(req.headers.host ?? '')) return json({ error: 'wrong host' }, 403);
  if (req.method === 'POST' && !hosts.some((h) => req.headers.origin === `http://${h}`)) return json({ error: 'wrong origin' }, 403);
  const path = (req.url ?? '/').split('?')[0];
  try {
    if (req.method === 'GET' && path === '/') {
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'x-frame-options': 'DENY', 'content-security-policy': "default-src 'self'; connect-src 'self'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; img-src 'self' data:; frame-ancestors 'none'" });
      return void res.end(readFileSync(HTML, 'utf8').replace('__TEST__', String(TEST)));
    }
    if (req.method === 'GET' && path === '/mark.svg') {
      res.writeHead(200, { 'content-type': 'image/svg+xml' });
      return void res.end(readFileSync(join(root, 'web', 'public', 'assets', 'logos', 'caisson-mark.svg')));
    }
    if (req.method === 'GET' && path === '/state') {
      const v = await alone(async () => ({ test: TEST, plan: { owner: p.owner, treasury: p.treasury, keeper: p.keeper ?? null, locked: !!p.sent.launcher }, contracts: { launcher: p.launcher, hook: p.hook, boost: p.boost }, preflight: await preflight(), ...(await status()) }));
      return json(v);
    }
    if (req.method === 'POST' && path === '/plan') {
      const b = await body(req);
      return json(await alone(async () => {
        if (p.sent.launcher) say('Kontrak utama sudah dikirim, jadi dompet admin dan kas tidak bisa diganti di sini.');
        for (const k of ['owner', 'treasury'] as const) if (!isAddress(b[k] ?? '')) say(k === 'owner' ? 'Sambungkan dompet admin dulu.' : 'Alamat dompet kas tidak benar.');
        if (b.keeper && !isAddress(b.keeper)) say('Alamat dompet robot tidak benar. Boleh dikosongkan.');
        const owner = getAddress(b.owner), treasury = getAddress(b.treasury), keeper = b.keeper ? getAddress(b.keeper) : null;
        if (BigInt(treasury) < 0x10000n || (keeper && BigInt(keeper) < 0x10000n)) say('Alamat itu bukan dompet biasa.');
        if ([pm, usdc, XLAYER.wokb, CREATE2].some((x) => same(x, treasury) || same(x, keeper))) say('Itu alamat kontrak, bukan dompet.');
        p = { owner, treasury, keeper, startBlock: Number(await pub.getBlockNumber()), sent: {} };
        done.clear();
        save();
        return { ok: true };
      }));
    }
    if (req.method === 'POST' && path === '/tx') {
      const { id, from } = await body(req);
      return json(await alone(async () => {
        if (!same(from, p.owner)) say('Dompet yang tersambung bukan dompet admin yang dipilih di awal.');
        const s = (await status()).steps.find((x) => x.state === 'now' || x.state === 'sent');
        if (!s || s.id !== id) say('Langkah ini sudah selesai atau belum gilirannya.');
        if (s!.state === 'sent' && !s!.slow) say('Transaksi langkah ini masih diproses jaringan.');
        const tx = txOf(id as StepId);
        const gas = await pub.estimateGas({ account: p.owner!, ...tx }).catch((e: Error) => say(`Simulasi gagal, jadi tidak dikirim: ${e.message.split('\n')[0]}`));
        return { from: p.owner, ...tx, value: '0x0', gas: toHex((gas * 125n) / 100n) };
      }));
    }
    if (req.method === 'POST' && path === '/sent') {
      const { id, hash } = await body(req);
      return json(await alone(async () => {
        if (!/^0x[0-9a-fA-F]{64}$/.test(hash ?? '') || !steps().includes(id as StepId)) say('Data transaksi tidak benar.');
        p.sent[id as StepId] = { hash: hash as Hex, at: Date.now() };
        if (id === 'launcher' || id === 'boost') delete p[id];
        save();
        return { ok: true };
      }));
    }
    if (TEST && req.method === 'POST' && path === '/fork-rpc') {
      const { method, params } = (await body(req)) as unknown as { method: string; params: unknown };
      if (!['eth_accounts', 'eth_sendTransaction', 'eth_getBalance', 'eth_chainId'].includes(method)) return json({ error: 'not allowed' }, 403);
      const r = await fetch(FORK_RPC, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }) });
      return json(await r.json());
    }
    json({ error: 'not found' }, 404);
  } catch (e) {
    if (!(e instanceof Said)) console.error(e);
    json({ error: e instanceof Said ? e.message : 'Jaringan tidak menjawab. Coba lagi sebentar.' }, 400);
  }
}

if (existsSync(OUT) && !existsSync(PROGRESS)) {
  console.error(`${OUT} already exists and was not made by this page. Nothing to do.`);
  process.exit(1);
}
createServer((q, s) => void handle(q, s)).listen(PORT, '127.0.0.1', () => console.log(`CAISSON deploy page (${TEST ? 'TEST, local fork' : 'X LAYER MAINNET'}): http://localhost:${PORT}`));
