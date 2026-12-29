import { readFileSync } from 'node:fs';
import { parseAbi, type Hex, type PublicClient } from 'viem';
import { NATIVE, XLAYER } from '../../shared/deployments';

/**
 * The small 24-hour line next to every token on /app/trade.
 *
 * Each point is the pool's own price at that moment, read from X Layer: one Multicall3 call at a past block returns
 * every pool at once, so a whole day (48 half hours) costs 48 calls, and after that one call per half hour.
 * A token younger than a day simply has a shorter line. What could not be read stays out; nothing is made up.
 */

export type SparkPool = { v: 2 | 3 | 4; address: string; t0: string; t1: string };
export type SparkRow = { token: string; decimals: number; priceUsd: number; pool: SparkPool };
type Quote = { decimals: number; stable: boolean };

const STEP = 1800;
const SLOTS = 48;
const WOKB = XLAYER.wokb.toLowerCase();
const abi = parseAbi([
  'function getReserves() view returns (uint112,uint112,uint32)',
  'function slot0() view returns (uint160,int24,uint16,uint16,uint16,uint8,bool)',
  'function getSlot0(bytes32) view returns (uint160,int24,uint24,uint24)',
]);

type Deps = { pub: PublicClient; file: string; writeAtomic: (path: string, body: string) => void; quotes: Record<string, Quote>; rows: () => SparkRow[] };

export function sparkHistory({ pub, file, writeAtomic, quotes, rows }: Deps) {
  /** `${pool}:${token}` -> moment -> price in USD (0 = the pool had no price yet) */
  const seen = new Map<string, Map<number, number>>();
  try {
    for (const [k, v] of JSON.parse(readFileSync(file, 'utf8')) as [string, [number, number][]][]) seen.set(k, new Map(v));
  } catch {
    /* first run */
  }

  const idOf = (r: SparkRow) => `${r.pool.address}:${r.token}`;
  const same = (a: string, b: string) => a === b || (a === NATIVE && b === WOKB);

  /** raw token1 per raw token0 */
  function ratioOf(v: 2 | 3 | 4, out: readonly unknown[]): number {
    if (v === 2) return Number(out[0]) > 0 ? Number(out[1]) / Number(out[0]) : 0;
    const s = Number(out[0]) / 2 ** 96;
    return s * s;
  }
  function usdOf(r: SparkRow, ratio: number, okbUsd: number): number {
    if (!(ratio > 0)) return 0;
    const t0 = r.pool.t0.toLowerCase(), t1 = r.pool.t1.toLowerCase();
    const is0 = same(t0, r.token);
    if (!is0 && !same(t1, r.token)) return 0;
    const q = quotes[is0 ? t1 : t0];
    if (!q) return 0;
    const usd = (is0 ? ratio : 1 / ratio) * 10 ** (r.decimals - q.decimals) * (q.stable ? 1 : okbUsd);
    return Number.isFinite(usd) && usd > 0 ? usd : 0;
  }

  async function readMoment(at: number, block: bigint, want: SparkRow[]) {
    const out = await pub.multicall({
      blockNumber: block,
      allowFailure: true,
      batchSize: 0, // one call, whatever its size
      contracts: [
        { abi, address: XLAYER.okbUsdPool as Hex, functionName: 'slot0' },
        ...want.map((r) => r.pool.v === 4
          ? { abi, address: XLAYER.stateView as Hex, functionName: 'getSlot0', args: [r.pool.address as Hex] }
          : { abi, address: r.pool.address as Hex, functionName: r.pool.v === 2 ? 'getReserves' : 'slot0' }),
      ] as never,
    }) as { status: 'success' | 'failure'; result?: readonly unknown[] }[];
    // the OKB/USD pool always answers: when it did not, the whole call failed and is tried again later
    const okb = out[0];
    if (okb?.status !== 'success' || !okb.result) return;
    const okbUsd = 10 ** 12 / ratioOf(3, okb.result);
    want.forEach((r, i) => {
      const x = out[i + 1];
      let m = seen.get(idOf(r));
      if (!m) seen.set(idOf(r), (m = new Map()));
      m.set(at, x?.status === 'success' && x.result ? usdOf(r, ratioOf(r.pool.v, x.result), okbUsd) : 0);
    });
  }

  let busy = false;
  async function refresh() {
    if (busy) return;
    busy = true;
    try {
      const all = rows();
      const head = await pub.getBlock();
      const now = Number(head.timestamp);
      const last = Math.floor((now - 20) / STEP) * STEP;
      const todo: { at: number; want: SparkRow[] }[] = [];
      for (let i = 0; i < SLOTS; i++) {
        const at = last - i * STEP;
        const want = all.filter((r) => !seen.get(idOf(r))?.has(at));
        if (want.length) todo.push({ at, want });
      }
      if (!todo.length) return;
      // X Layer makes one block a second, so a moment is a block number away
      for (let i = 0; i < todo.length; i += 3) await Promise.all(todo.slice(i, i + 3).map((x) => readMoment(x.at, head.number - BigInt(now - x.at), x.want)));
      const keep = new Set(all.map(idOf));
      const first = last - (SLOTS - 1) * STEP;
      for (const [k, m] of seen) {
        for (const at of m.keys()) if (at < first) m.delete(at);
        if (!keep.has(k) || !m.size) seen.delete(k);
      }
      writeAtomic(file, JSON.stringify([...seen].map(([k, m]) => [k, [...m]])));
    } finally {
      busy = false;
    }
  }

  /** token -> prices over the last 24 hours, oldest first, ending with the live price. */
  function all(): Record<string, number[]> {
    const out: Record<string, number[]> = {};
    for (const r of rows()) {
      const m = seen.get(idOf(r));
      if (!m) continue;
      const line = [...m].sort((a, b) => a[0] - b[0]).map((x) => x[1]).filter((p) => p > 0);
      if (r.priceUsd > 0) line.push(r.priceUsd);
      if (line.length > 1) out[r.token] = line.map((p) => Number(p.toPrecision(5)));
    }
    return out;
  }
  return { refresh, all };
}
