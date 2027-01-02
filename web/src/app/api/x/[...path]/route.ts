import { INDEXER_URL, SERVER_URL } from "@/lib/config";

/**
 * One door for the app's data. The browser never talks to the indexer or the metadata server directly.
 *   GET  /api/x/img/<hash>.<ext>      coin image (from the metadata server)
 *   GET  /api/x/scan/<token>, /api/x/profile/<coin>, /api/x/hidden
 *   GET  /api/x/market/...             every Uniswap token on X Layer (list, 24 h lines, pools, candles, trades, search, logos)
 *   POST /api/x/upload, /api/x/metadata, /api/x/profile/<coin>
 *   GET  /api/x/<anything else>       the indexer API, with each coin given its image, description, category and
 *                                     links, and coins the admin hid removed everywhere.
 * Metadata is only read from our own metadata server (a coin's on-chain URI is free text, so it is never fetched
 * as given), and only when the URI has the content-addressed shape that server writes.
 */

type Json = Record<string, unknown>;
type Meta = { image: string | null; description: string; category: string; links: Record<string, string> };

const META_RE = /\/m\/([0-9a-f]{64})\.json$/;
const IMG_RE = /\/i\/([0-9a-f]{64}\.(?:png|jpg|webp|gif))$/;
const FILE_RE = /^[0-9a-f]{64}\.(png|jpg|webp|gif)$/;
const ADDR_RE = /^0x[0-9a-fA-F]{40}$/;
const SERVER_GET = new Set(["scan", "profile", "hidden"]);
const SERVER_POST = new Set(["upload", "metadata", "profile"]);

async function get<J>(url: string, ms = 8000): Promise<J | null> {
  try {
    const r = await fetch(url, { cache: "no-store", signal: AbortSignal.timeout(ms) });
    return r.ok ? ((await r.json()) as J) : null;
  } catch {
    return null;
  }
}

// ---- metadata (content-addressed, so it never changes: cached for the life of the process)
const metaCache = new Map<string, Meta | null>();
const EMPTY: Meta = { image: null, description: "", category: "", links: {} };

async function metaOf(uri: unknown): Promise<Meta> {
  const m = typeof uri === "string" ? uri.match(META_RE) : null;
  if (!m) return EMPTY;
  const hash = m[1]!;
  const hit = metaCache.get(hash);
  if (hit !== undefined) return hit ?? EMPTY;
  const j = await get<Json>(`${SERVER_URL}/m/${hash}.json`, 4000);
  if (!j) return EMPTY; // not cached: the server may just be down
  const img = typeof j.image === "string" ? j.image.match(IMG_RE) : null;
  const links: Record<string, string> = {};
  if (j.links && typeof j.links === "object") {
    for (const k of ["website", "x", "telegram"]) {
      const v = (j.links as Json)[k];
      if (typeof v === "string" && /^https:\/\//.test(v)) links[k] = v;
    }
  }
  const meta: Meta = {
    image: img ? `/api/x/img/${img[1]}` : null,
    description: typeof j.description === "string" ? j.description.slice(0, 280) : "",
    category: typeof j.category === "string" ? j.category.slice(0, 16) : "",
    links,
  };
  if (metaCache.size > 20_000) metaCache.clear();
  metaCache.set(hash, meta);
  return meta;
}

// ---- hidden coins (admin moderation), refreshed every 15 s; unknown = hide nothing but say so
let hiddenAt = 0;
let hidden = new Set<string>();
async function hiddenSet(): Promise<Set<string>> {
  if (Date.now() - hiddenAt < 15_000) return hidden;
  const j = await get<{ coins: { coin: string }[] }>(`${SERVER_URL}/hidden`, 3000);
  if (j && Array.isArray(j.coins)) {
    hidden = new Set(j.coins.map((c) => String(c.coin).toLowerCase()));
    hiddenAt = Date.now();
  }
  return hidden;
}

const isCoin = (v: unknown): boolean => !!v && typeof v === "object" && typeof (v as Json).address === "string" && "metadataUri" in (v as Json) && "taxBps" in (v as Json);

async function dress(c: Json): Promise<Json> {
  return { ...c, ...(await metaOf(c.metadataUri)) };
}

/** Walks an indexer response: dresses coin objects, adds images to trade tapes, drops hidden coins. */
async function enrich(v: unknown, hide: Set<string>): Promise<unknown> {
  if (Array.isArray(v)) {
    const out = await Promise.all(v.map((x) => enrich(x, hide)));
    return out.filter((x) => x !== HIDDEN);
  }
  if (!v || typeof v !== "object") return v;
  const o = v as Json;
  if (isCoin(o)) return hide.has(String(o.address).toLowerCase()) ? HIDDEN : dress(o);
  // rows that point at a coin: trades (coin + coinInfo), boosts, positions
  const ref = typeof o.coin === "string" ? o.coin : isCoin(o.coin) ? String((o.coin as Json).address) : null;
  if (ref && hide.has(ref.toLowerCase())) return HIDDEN;
  const out: Json = {};
  for (const [k, val] of Object.entries(o)) {
    if (k === "coinInfo" && val && typeof val === "object" && !isCoin(val)) {
      const info = val as Json;
      out[k] = { ...info, image: (await metaOf(info.metadataUri)).image };
    } else out[k] = await enrich(val, hide);
    if (out[k] === HIDDEN) out[k] = null;
  }
  return out;
}
const HIDDEN = Symbol("hidden");

async function withEdits(coin: Json): Promise<void> {
  const p = await get<{ profile: { links?: Record<string, string>; description?: string; timestamp?: number } | null }>(`${SERVER_URL}/profile/${String(coin.address)}`, 3000);
  if (!p?.profile) return;
  coin.links = p.profile.links ?? coin.links;
  if (typeof p.profile.description === "string") coin.description = p.profile.description;
  coin.profileEditedAt = p.profile.timestamp ?? null;
}

/** The visitor's address, so the metadata server can limit each visitor on their own. */
const forwarded = (req: Request) => ({ "x-forwarded-for": req.headers.get("x-forwarded-for") ?? "" });

const json = (body: unknown, status = 200) => Response.json(body, { status, headers: { "cache-control": "no-store" } });

export async function GET(req: Request, ctx: { params: Promise<{ path: string[] }> }) {
  const { path } = await ctx.params;
  const head = path[0] ?? "";
  const search = new URL(req.url).search;

  if (head === "img") {
    const file = path[1] ?? "";
    if (path.length !== 2 || !FILE_RE.test(file)) return json({ error: "not found" }, 404);
    try {
      const r = await fetch(`${SERVER_URL}/i/${file}`, { signal: AbortSignal.timeout(8000) });
      if (!r.ok) return json({ error: "not found" }, 404);
      return new Response(r.body, {
        headers: { "content-type": r.headers.get("content-type") ?? "application/octet-stream", "cache-control": "public, max-age=31536000, immutable", "x-content-type-options": "nosniff" },
      });
    } catch {
      return json({ error: "unreachable" }, 502);
    }
  }

  if (head === "market") {
    const [, what, arg] = path;
    const ok = what === "tokens" || what === "sparks" || what === "search" ? path.length === 2 : ["token", "candles", "trades", "logo"].includes(what ?? "") && path.length === 3 && ADDR_RE.test(arg ?? "");
    if (!ok) return json({ error: "not found" }, 404);
    try {
      const r = await fetch(`${SERVER_URL}/${path.join("/")}${search}`, { headers: forwarded(req), cache: "no-store", signal: AbortSignal.timeout(20_000) });
      if (what === "logo") return new Response(r.ok ? r.body : null, { status: r.status, headers: { "content-type": r.headers.get("content-type") ?? "application/octet-stream", "cache-control": r.headers.get("cache-control") ?? "no-store", "x-content-type-options": "nosniff" } });
      return new Response(await r.text(), { status: r.status, headers: { "content-type": "application/json", "cache-control": "no-store" } });
    } catch {
      return json({ error: "unreachable" }, 502);
    }
  }

  if (SERVER_GET.has(head)) {
    if (head !== "hidden" && !(path.length === 2 && ADDR_RE.test(path[1]!))) return json({ error: "bad address" }, 400);
    try {
      const r = await fetch(`${SERVER_URL}/${path.join("/")}`, { headers: forwarded(req), cache: "no-store", signal: AbortSignal.timeout(25_000) });
      return new Response(await r.text(), { status: r.status, headers: { "content-type": "application/json", "cache-control": "no-store" } });
    } catch {
      return json({ error: "unreachable" }, 502);
    }
  }

  if (!path.every((p) => /^[A-Za-z0-9_.-]{1,80}$/.test(p))) return json({ error: "bad path" }, 400);
  let r: Response;
  try {
    r = await fetch(`${INDEXER_URL}/${path.join("/")}${search}`, { cache: "no-store", signal: AbortSignal.timeout(12_000) });
  } catch {
    return json({ error: "unreachable" }, 502);
  }
  if (!r.ok) return new Response(await r.text(), { status: r.status, headers: { "content-type": "application/json" } });
  const hide = await hiddenSet();
  const body = await enrich(await r.json(), hide);
  if (body === HIDDEN) return json({ error: "not found" }, 404);
  // a coin page and the creator's own list: later edits (links, description) replace the launch values
  const b = body as Json | null;
  if (head === "coins" && path.length === 2 && isCoin(b?.coin)) await withEdits(b!.coin as Json);
  if (head === "creator" && Array.isArray(b?.coins)) await Promise.all((b!.coins as Json[]).filter(isCoin).map(withEdits));
  return json(body);
}

export async function POST(req: Request, ctx: { params: Promise<{ path: string[] }> }) {
  const { path } = await ctx.params;
  const head = path[0] ?? "";
  if (!SERVER_POST.has(head)) return json({ error: "not found" }, 404);
  if (head === "profile" ? !(path.length === 2 && ADDR_RE.test(path[1]!)) : path.length !== 1) return json({ error: "bad path" }, 400);
  const len = Number(req.headers.get("content-length") ?? 0);
  if (len > 6 * 1024 * 1024) return json({ error: "too large" }, 413);
  try {
    const r = await fetch(`${SERVER_URL}/${path.join("/")}`, {
      method: "POST",
      headers: { "content-type": req.headers.get("content-type") ?? "application/json", "x-forwarded-for": req.headers.get("x-forwarded-for") ?? "" },
      body: await req.arrayBuffer(),
      cache: "no-store",
      signal: AbortSignal.timeout(20_000),
    });
    return new Response(await r.text(), { status: r.status, headers: { "content-type": "application/json", "cache-control": "no-store" } });
  } catch {
    return json({ error: "unreachable" }, 502);
  }
}
