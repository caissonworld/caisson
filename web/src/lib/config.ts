/** Public, read-only data sources the browser may call directly. */
export const XLAYER_RPC = "https://rpc.xlayer.tech";
export const OKB_TICKER = "https://www.okx.com/api/v5/market/ticker?instId=OKB-USDT";

/** Our own backend, read by the Next.js server only (no CORS, never exposed to the browser). */
export const INDEXER_URL = (process.env.CAISSON_INDEXER_URL || "http://localhost:5610").replace(/\/+$/, "");
export const SERVER_URL = (process.env.CAISSON_SERVER_URL || "http://localhost:5620").replace(/\/+$/, "");

/** Fallback OKB price used until the live price arrives. */
export const OKB_FALLBACK = 85.9;
