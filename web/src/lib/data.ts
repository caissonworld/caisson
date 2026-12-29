// Server only: imported by the page (a server component), never by client code.
import { INDEXER_URL, SERVER_URL } from "./config";
import { fmtAmt, fmtFee, type TapeItem } from "./tape";

const NATIVE = "0x0000000000000000000000000000000000000000";
const T = 1500; // ms; the page never waits long for a sleeping backend

type Trade = {
  coin: string; isBuy: boolean; quoteAmount: string; tax: string; firstBuy: boolean;
  coinInfo: { symbol: string; metadataUri: string; quote: string };
};

async function get<J>(url: string): Promise<J | null> {
  try {
    const r = await fetch(url, { cache: "no-store", signal: AbortSignal.timeout(T) });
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
    const q = String(t.coinInfo?.quote).toLowerCase() === NATIVE ? "okb" : "usdc";
    const dec = q === "okb" ? 18 : 6;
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
