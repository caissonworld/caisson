/**
 * Read-only check of a finished deployment: `npx tsx scripts/deploy-check.ts [196|deploy-test|fork]`.
 * Compares every contract's code with the tested build, prints the live settings, and simulates launches with
 * eth_call (nothing is sent, nothing costs gas).
 */
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createPublicClient, http, type Abi, type Hex } from 'viem';
import { FORK_RPC, NATIVE, XLAYER } from '../shared/deployments';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const name = process.argv[2] || '196';
const d = JSON.parse(readFileSync(join(root, 'contracts', 'deployments', `${name}.json`), 'utf8')) as Record<string, Hex>;
const pub = createPublicClient({ transport: http(name === '196' ? process.env.CAISSON_RPC || XLAYER.rpc : FORK_RPC) });
type Artifact = { abi: Abi; deployedBytecode: { object: Hex; immutableReferences?: Record<string, { start: number; length: number }[]> } };
const art = (n: string) => JSON.parse(readFileSync(join(root, 'contracts', 'out', `${n}.sol`, `${n}.json`), 'utf8')) as Artifact;
let bad = 0;
const line = (ok: boolean, what: string, more = '') => { if (!ok) bad++; console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}${more ? `  ${more}` : ''}`); };

for (const [key, n] of [['launcher', 'CaissonLauncher'], ['tokenDeployer', 'CaissonTokenDeployer'], ['hook', 'CaissonHook'], ['boost', 'CaissonBoost'], ...(d.affiliate ? [['affiliate', 'CaissonAffiliate'] as const] : [])] as const) {
  const a = art(n);
  const x = Buffer.from(((await pub.getCode({ address: d[key] })) ?? '0x').slice(2), 'hex');
  const y = Buffer.from(a.deployedBytecode.object.slice(2), 'hex');
  for (const refs of Object.values(a.deployedBytecode.immutableReferences ?? {})) for (const r of refs) { x.fill(0, r.start, r.start + r.length); y.fill(0, r.start, r.start + r.length); }
  line(x.length > 0 && x.equals(y), `${n} is the tested code`, `${d[key]}, ${x.length} bytes`);
}
const L = art('CaissonLauncher').abi;
const read = (functionName: string, args: unknown[] = []) => pub.readContract({ abi: L, address: d.launcher, functionName, args } as never) as Promise<unknown>;
for (const k of ['owner', 'treasury', 'keeper', 'hook'] as const) { const v = String(await read(k)); line(v.toLowerCase() === d[k].toLowerCase(), `launcher.${k}`, v); }
const share = Number(await read('currentPlatformShare'));
line(share <= 2_000, 'platform share is within its cap of 20% of the tax', `now ${share / 100}%`);

const from: Hex = '0x00000000000000000000000000000000000a11ce';
const base = { name: 'Check', symbol: 'CHECK', metadataURI: 'https://example.invalid/x.json', quote: NATIVE, tier: 0, taxBps: 300, dividend: false, holderBps: 0, burnBps: 0, antiSnipe: true, firstBuy: 0n };
async function launch(what: string, over: Partial<Record<keyof typeof base, unknown>>, want: boolean) {
  const p = { ...base, ...over };
  const value = p.quote === NATIVE ? (p.firstBuy as bigint) : 0n;
  try {
    await pub.simulateContract({ account: from, abi: L, address: d.launcher, functionName: 'launch', args: [p], value, stateOverride: [{ address: from, balance: 10n ** 20n }] } as never);
    line(want, `simulated launch: ${what}`, want ? '' : 'went through but should be refused');
  } catch (e) { line(!want, `simulated launch: ${what}`, want ? (e as Error).message.split('\n').slice(0, 3).join(' ') : 'refused, as it should be'); }
}
await launch('OKB $3K, first buy 1 OKB', { firstBuy: 10n ** 18n }, true);
await launch('OKB $5K, dividend coin', { tier: 1, dividend: true, holderBps: 5000, burnBps: 2000 }, true);
await launch('USDC $3K', { quote: d.usdc }, true);
await launch('USDC $5K, no anti-sniper', { quote: d.usdc, tier: 1, antiSnipe: false, taxBps: 500 }, true);
await launch('first buy above the cap', { firstBuy: 11n * 10n ** 17n }, false);
await launch('trade tax above 5%', { taxBps: 600 }, false);
console.log(bad ? `${bad} problem(s)` : 'all good');
process.exit(bad ? 1 : 0);
