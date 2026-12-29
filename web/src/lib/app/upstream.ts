// Server only: sends JSON-RPC calls to the first upstream that answers. The free X Layer RPCs refuse above a few
// requests a second and limit the batch size, so a refused part moves on to the next one.
import { RPC_URLS } from "./server";

export type Call = { jsonrpc?: string; id?: unknown; method: string; params?: unknown };
type Answer = { jsonrpc: string; id: unknown; result?: unknown; error?: { code?: number; message?: string } };

const ups = RPC_URLS.map((url) => ({ url, max: /drpc\.org/.test(url) ? 3 : 10, restUntil: 0 }));
const refused = (a: Answer) => !!a.error && (a.error.code === -32005 || a.error.code === -32016 || a.error.code === -32014 || /rate limit|too many|free (tier|plan)/i.test(a.error.message ?? ""));

async function ask(up: (typeof ups)[number], calls: Call[]): Promise<Answer[] | null> {
  try {
    // own ids: two visitors' calls may carry the same one
    const body = calls.map((c, i) => ({ jsonrpc: "2.0", id: i, method: c.method, params: c.params ?? [] }));
    const r = await fetch(up.url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body.length === 1 ? body[0] : body), cache: "no-store", signal: AbortSignal.timeout(10_000) });
    const j = (await r.json()) as Answer | Answer[];
    const list = Array.isArray(j) ? j : [j];
    const out = calls.map((_, i) => list.find((a) => a.id === i));
    if (out.some((a) => !a || refused(a))) throw new Error("refused");
    return (out as Answer[]).map((a, i) => ({ ...a, id: calls[i]!.id ?? null }));
  } catch {
    if (ups.length > 1) up.restUntil = Date.now() + 1_500;
    return null;
  }
}

/** Answers in the order of `calls`. */
export async function forward(calls: Call[], order = [...ups].sort((a, b) => Number(a.restUntil > Date.now()) - Number(b.restUntil > Date.now()))): Promise<Answer[]> {
  const [up, ...rest] = order;
  if (!up) return calls.map((c) => ({ jsonrpc: "2.0", id: c.id ?? null, error: { code: -32005, message: "the network is busy, try again" } }));
  const parts: Call[][] = [];
  for (let i = 0; i < calls.length; i += up.max) parts.push(calls.slice(i, i + up.max));
  return (await Promise.all(parts.map(async (p) => (await ask(up, p)) ?? forward(p, rest)))).flat();
}
