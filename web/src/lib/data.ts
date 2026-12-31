// Server only: imported by the page (a server component), never by client code.
import { INDEXER_URL, SERVER_URL } from "./config";
import { MEME_QUOTES, quoteDecimals, quoteSymbol, STOCK_QUOTES } from "./app/quotes";
import { fmtAmt, fmtFee, type TapeItem } from "./tape";

const T = 1500; // ms; the page never waits long for a sleeping backend

type Trade = {
  coin: string; isBuy: boolean; quoteAmount: string; tax: string; firstBuy: boolean;
  coinInfo: { symbol: string; metadataUri: string; quote: string };
};

async function get<J>(url: string, ms = T): Promise<J | null> {
  try {
    const r = await fetch(url, { cache: "no-store", signal: AbortSignal.timeout(ms) });
    return r.ok ? ((await r.json()) as J) : null;
  } catch {
    return null;
  }
}

const units = (raw: string, dec: number) => {
  try { return Number(BigInt(raw)) / 10 ** dec; } catch { return 0; }
};
// The metadata URI on chain is free text written by the launcher, so it is never fetched as-is:
// only its content hash is used, and the JSON is read from our own server. Images go through the
// app's same-origin proxy (/api/x/img/<hash>.<ext>).
const META_RE = /\/m\/([0-9a-f]{64})\.json$/;
const IMG_RE = /\/i\/([0-9a-f]{64}\.(?:png|jpg|webp|gif))$/;
const metaHash = (u: unknown) => (typeof u === "string" ? u.match(META_RE)?.[1] ?? null : null);
const imgPath = (u: unknown) => {
  const m = typeof u === "string" ? u.match(IMG_RE) : null;
  return m ? `/api/x/img/${m[1]}` : null;
};

/** A tokenised stock or a meme coin the launcher allows as a pair right now, with its dollar price. */
export type OpenPair = { address: string; symbol: string; name: string; usd: number };
/** `share` is CAISSON's part of the trade tax for coins launched now, in basis points; null until the launcher was read. */
export type OpenPairs = { stocks: OpenPair[]; memes: OpenPair[]; share: number | null };

type Terms = { platformShareBps?: number; quotes?: { quote: string; enabled: boolean; usd: number | null }[] };
const FRESH = 60_000;
let known: { at: number; list: OpenPairs } | null = null;
let asking: Promise<void> | null = null;

/**
 * Stocks and meme coins open for launches, and CAISSON's share right now, read from the launcher through our indexer. The answer is kept for a minute and refreshed
 * behind the visitor, so only the very first visit after a restart waits. No answer yet = none is mentioned.
 */
export async function openPairs(): Promise<OpenPairs> {
  if (!known || Date.now() - known.at > FRESH) {
    asking ??= get<Terms>(`${INDEXER_URL}/terms`, 8000).then((t) => {
      if (!Array.isArray(t?.quotes)) return;
      const open = new Map(t.quotes.filter((q) => q.enabled && q.usd).map((q) => [String(q.quote).toLowerCase(), Number(q.usd)]));
      const now = (all: readonly { address: string; symbol: string; name: string }[]): OpenPair[] =>
        all.flatMap((s) => (open.has(s.address) ? [{ address: s.address, symbol: s.symbol, name: s.name, usd: open.get(s.address)! }] : []));
      known = { at: Date.now(), list: { stocks: now(STOCK_QUOTES), memes: now(MEME_QUOTES), share: typeof t.platformShareBps === "number" ? t.platformShareBps : null } };
    }).finally(() => { asking = null; });
    if (!known) await Promise.race([asking, new Promise((ok) => setTimeout(ok, T))]);
  }
  return known?.list ?? { stocks: [], memes: [], share: null };
}

/**
 * Latest trades for the earnings tape, from our own indexer.
 * Hidden coins are removed; if the hidden list cannot be read, nothing live is shown (the example set is used).
 */
export async function liveTape(): Promise<TapeItem[] | null> {
  const [trades, hidden] = await Promise.all([
    get<Trade[]>(`${INDEXER_URL}/trades?limit=40`),
    get<{ coins: { coin: string }[] }>(`${SERVER_URL}/hidden`),
  ]);
  if (!Array.isArray(trades) || !hidden || !Array.isArray(hidden.coins)) return null;
  const hide = new Set(hidden.coins.map((h) => String(h.coin).toLowerCase()));
  const rows = trades.filter((t) => !t.firstBuy && !hide.has(String(t.coin).toLowerCase())).slice(0, 16);
  if (rows.length < 3) return null;

  const hashes = [...new Set(rows.map((t) => metaHash(t.coinInfo?.metadataUri)).filter((h): h is string => !!h))].slice(0, 10);
  const metas = await Promise.all(hashes.map((h) => get<{ image?: string }>(`${SERVER_URL}/m/${h}.json`)));
  const img = new Map(hashes.map((h, n) => [h, imgPath(metas[n]?.image)]));

  return rows.map((t) => {
    const quote = String(t.coinInfo?.quote);
    const q = quoteSymbol(quote);
    const dec = quoteDecimals(quote);
    return {
      img: img.get(metaHash(t.coinInfo?.metadataUri) ?? "") ?? null,
      sym: String(t.coinInfo?.symbol || "?").slice(0, 12),
      buy: !!t.isBuy,
      amt: fmtAmt(q, units(t.quoteAmount, dec)),
      quote: q,
      fee: fmtFee(q, units(t.tax, dec)),
    };
  });
}
