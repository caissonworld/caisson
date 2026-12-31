// Mirror of ../../../../shared/quotes.ts (the indexer and the server price and name the same list): change both together.
// Tokenised stocks and meme coins a coin can be paired with besides OKB and USDC. Pure data: no "@/" aliases, no browser APIs.
import { NATIVE } from "./chain";
import type { MarketPool } from "./market";

/**
 * Wrapped xStocks (ERC-20, 18 decimals), in the order the launch form shows them. `pool` is the token's deepest
 * Uniswap v3 pool, against a dollar stablecoin (6 decimals, fee 0.05%); it is how a buyer's OKB becomes the stock
 * token on the way into the coin. Read from the chain on 2026-12-30. A pair shows up in the app only after the
 * launcher allows it.
 */
export const STOCK_QUOTES = [
  { address: "0xa8ddb5cd96b5222afe198316e9a57caa642850d5", symbol: "wNVDAx", name: "NVIDIA", pool: "0x2a2b11730c2b6d99a58034a869dd810d7300a7b2", stable: "0x4ae46a509f6b1d9056937ba4500cb143933d2dc8" },
  { address: "0x8e2eed8b8b5e13ea7bf38e50d7821d2c57309072", symbol: "wSPCXx", name: "SpaceX", pool: "0x535aabfaf9a6fbc1a04317b98885706dc6bf1650", stable: "0x4ae46a509f6b1d9056937ba4500cb143933d2dc8" },
  { address: "0xc3fdbe3a68ee5de461d30415a8165cf9aefe1171", symbol: "wTSLAx", name: "Tesla", pool: "0x6a58944eed3d2074e137eb4e94b302fe4af247a6", stable: "0xb6ceceab302e2e4948951ee7843fc24e92933061" },
  { address: "0x943bf64d566c32a2bcd41ac92fb63c111cc9de8f", symbol: "wAAPLx", name: "Apple", pool: "0xfdd9f2a36645ab7a65e04b32cc23a4184728b47c", stable: "0xb6ceceab302e2e4948951ee7843fc24e92933061" },
  { address: "0x166fbe68274b6a47e025f4ba17388c539f1fa1d0", symbol: "wMSFTx", name: "Microsoft", pool: "0x66187278490a70a8ac26a6e159eb045f82dbfb57", stable: "0x4ae46a509f6b1d9056937ba4500cb143933d2dc8" },
  { address: "0xe840946ffebcd66b7c4e95095effafadfa0d0e56", symbol: "wMETAx", name: "Meta", pool: "0xfad9e3c7550768fd4f34bc9cefd365cc193c0fb0", stable: "0x4ae46a509f6b1d9056937ba4500cb143933d2dc8" },
  { address: "0x459d3ae62b86cc6125e06260dddfd3afed24a877", symbol: "wGMEx", name: "GameStop", pool: "0xb666c6572e0a76d0f0739f375be3c8a6dc02f84f", stable: "0xb6ceceab302e2e4948951ee7843fc24e92933061" },
  { address: "0xe7e553cd128f0011777323a0b44a7b96ea1cb540", symbol: "wSPYx", name: "S&P 500", pool: "0x07c40850d14064d20eb0afdef9574675392f2c11", stable: "0x4ae46a509f6b1d9056937ba4500cb143933d2dc8" },
  { address: "0x4c1ae29c159838fc1b224636e28e086eb69101f7", symbol: "wQQQx", name: "Nasdaq 100", pool: "0x2bd90724ffc80ba22ec7af8cfd2b4b51ff395b04", stable: "0xb6ceceab302e2e4948951ee7843fc24e92933061" },
  { address: "0x41333df9e7639188bbfca5522dc4844398af9f9e", symbol: "wTCENTx", name: "Tencent", pool: "0xc89d8b547cea7cdeaa7474e7a90b6bad01fe992f", stable: "0x4ae46a509f6b1d9056937ba4500cb143933d2dc8" },
  { address: "0x076cf393e701839fc7a5832d2c68aafa235682ae", symbol: "wXIAOx", name: "Xiaomi", pool: "0xdc7f2f41b48cd4f482d8c900ac2fa1b5ad058417", stable: "0xb6ceceab302e2e4948951ee7843fc24e92933061" },
  { address: "0x4ebf5fd25b02022afad96e2fa25da54a246fded0", symbol: "wPOPMTx", name: "Pop Mart", pool: "0x4cd5c98fed5cc94876078cfb914f71b33a83152d", stable: "0xb6ceceab302e2e4948951ee7843fc24e92933061" },
] as const;

export type StockQuote = (typeof STOCK_QUOTES)[number];

/**
 * Meme coins of X Layer (18 decimals, no transfer tax). `pool` is the coin's deepest pool, against OKB: it is how a
 * buyer's OKB becomes the meme coin on the way in, and `poolFee` is what that pool keeps of each swap, in percent
 * (measured with small amounts). Read from the chain on 2026-12-31. Shown only while the launcher allows the pair.
 */
export type MemeQuote = { address: string; symbol: string; name: string; logo: string; poolFee: number; pool: MarketPool };
export const MEME_QUOTES: readonly MemeQuote[] = [
  {
    address: "0x1ec639bd0da5b45b63f2939fc9b9bf3c36aa98bb", symbol: "量子猫", name: "Quantum Cat", logo: "/assets/logos/memes/quantum-cat.png", poolFee: 0.3,
    pool: { v: 2, address: "0x59a94ded8ad2943992a2df652d26762dbe269834", t0: "0x1ec639bd0da5b45b63f2939fc9b9bf3c36aa98bb", t1: "0xe538905cf8410324e03a5a23c1c177a474d59b2b", fee: 3000, tickSpacing: 0, hooks: NATIVE, reserveUsd: 0 },
  },
];
export const STOCK_POOL_FEE = 500;

const STOCK = new Map<string, StockQuote>(STOCK_QUOTES.map((s) => [s.address.toLowerCase(), s]));
const BY_SYMBOL = new Map<string, StockQuote>(STOCK_QUOTES.map((s) => [s.symbol, s]));
const MEME = new Map<string, MemeQuote>(MEME_QUOTES.map((m) => [m.address, m]));
const MEME_LOGO = new Map<string, string>(MEME_QUOTES.map((m) => [m.symbol, m.logo]));

export const stockQuote = (quote: string | null | undefined): StockQuote | undefined => (quote ? STOCK.get(quote.toLowerCase()) : undefined);
export const memeQuote = (quote: string | null | undefined): MemeQuote | undefined => (quote ? MEME.get(quote.toLowerCase()) : undefined);
/** A pair that is a token with a price of its own: a stock or a meme coin. */
export const tokenQuote = (quote: string | null | undefined): StockQuote | MemeQuote | undefined => stockQuote(quote) ?? memeQuote(quote);
export const isNative = (quote: string) => quote.toLowerCase() === NATIVE;
/** USDC has 6 decimals; OKB, the stock tokens and the meme coins have 18. */
export const quoteDecimals = (quote: string) => (isNative(quote) || tokenQuote(quote) ? 18 : 6);
export const quoteSymbol = (quote: string) => (isNative(quote) ? "OKB" : (tokenQuote(quote)?.symbol ?? "USDC"));
/** The logo of a quote asset by its symbol. All of them are files of our own site (public/assets/logos). */
/** Stock tokens that had no published logo on 2026-12-30: they show their issuer's (xStocks) until one exists. */
const NO_LOGO = new Set(["wGMEx", "wQQQx"]);
export const quoteLogo = (symbol: string) => {
  const s = BY_SYMBOL.get(symbol), meme = MEME_LOGO.get(symbol);
  if (meme) return meme;
  if (NO_LOGO.has(symbol)) return "/assets/logos/xstocks.png";
  return s ? `/assets/logos/stocks/${symbol}.${symbol === "wSPCXx" ? "webp" : "png"}` : symbol === "USDC" ? "/assets/logos/usdc.svg" : "/assets/logos/okb.png";
};
