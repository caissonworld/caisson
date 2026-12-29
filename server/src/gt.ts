/**
 * GeckoTerminal's keyless API, shared by Scan and the market pages.
 *
 * Measured 2026-12-29: about 10 calls a minute per IP, then HTTP 429. Everything here is built around that budget:
 * one queue for the whole server, answers cached and shared, a pause after a 429, and background work that only
 * uses what visitors leave over. Live prices and trades do not come from here but from the chain (market.ts).
 */
export const GT = 'https://api.geckoterminal.com/api/v2/networks/x-layer';
const PER_MINUTE = Math.max(1, Number(process.env.CAISSON_GT_PER_MINUTE || 9));
const BACKGROUND = Math.max(1, Math.floor(PER_MINUTE / 2));

const calls: number[] = [];
let pausedUntil = 0;
const recent = () => {
  const now = Date.now();
  while (calls.length && now - calls[0]! > 60_000) calls.shift();
  return calls.length;
};

/** Takes a slot, waiting up to `wait` ms for one. False = none free. */
async function slot(max: number, wait: number): Promise<boolean> {
  const until = Date.now() + wait;
  for (;;) {
    const now = Date.now();
    if (now >= pausedUntil && recent() < max) {
      calls.push(now);
      return true;
    }
    if (now >= until) return false;
    await new Promise((r) => setTimeout(r, Math.min(400, until - now)));
  }
}

type Hit = { at: number; data: unknown };
const cache = new Map<string, Hit>();
const inflight = new Map<string, Promise<unknown | null>>();

/**
 * GET a GeckoTerminal path (relative to the X Layer network, or a full URL on their host).
 * Fresh enough answers come from memory; an old answer is returned when a new one cannot be fetched.
 * null = not known right now (never "does not exist").
 */
export async function gt(path: string, o: { ttl: number; background?: boolean; wait?: number }): Promise<unknown | null> {
  const url = path.startsWith('https://api.geckoterminal.com/') ? path : `${GT}${path}`;
  const hit = cache.get(url);
  if (hit && Date.now() - hit.at < o.ttl) return hit.data;
  const running = inflight.get(url);
  if (running) return running;
  const job = (async () => {
    if (!(await slot(o.background ? BACKGROUND : PER_MINUTE, o.wait ?? 8_000))) return hit?.data ?? null;
    try {
      const r = await fetch(url, { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(9_000) });
      if (r.status === 429) pausedUntil = Date.now() + 20_000;
      if (!r.ok) return hit?.data ?? null;
      const data = (await r.json()) as unknown;
      if (cache.size > 3_000) for (const k of [...cache.keys()].slice(0, 1_000)) cache.delete(k);
      cache.delete(url);
      cache.set(url, { at: Date.now(), data });
      return data;
    } catch {
      return hit?.data ?? null;
    }
  })().finally(() => inflight.delete(url));
  inflight.set(url, job);
  return job;
}
