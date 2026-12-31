// What a coin can be paired with besides OKB and USDC: tokenised stocks and a few meme coins of X Layer.
// The web keeps a mirror of this list in web/src/lib/app/quotes.ts: change both together.
import { NATIVE, XLAYER } from './deployments';

const USDC = '0xb6ceceab302e2e4948951ee7843fc24e92933061' as const;
const USDG = '0x4ae46a509f6b1d9056937ba4500cb143933d2dc8' as const;

/**
 * Wrapped xStocks (ERC-20, 18 decimals), in the order the launch form shows them. A pair only works for new launches
 * after the owner has allowed it in the launcher (setQuote); this list is what the indexer, the server and the web
 * know how to price and name.
 *
 * `pool` is the token's deepest Uniswap v3 pool against a dollar stablecoin with 6 decimals (fee 0.05%); only stocks
 * whose pool held more than about $150,000 are listed. All of it read from the chain on 2026-12-30.
 * `graduateAt` is the market cap in whole stock tokens that counts as graduated (about $60,000 on that day); it is
 * a fixed number, like the 700 OKB of an OKB pair, so that indexing the same blocks always gives the same answer.
 */
export const STOCK_QUOTES = [
  { address: '0xa8ddb5cd96b5222afe198316e9a57caa642850d5', symbol: 'wNVDAx', name: 'NVIDIA', pool: '0x2a2b11730c2b6d99a58034a869dd810d7300a7b2', stable: USDG, graduateAt: 424n },
  { address: '0x8e2eed8b8b5e13ea7bf38e50d7821d2c57309072', symbol: 'wSPCXx', name: 'SpaceX', pool: '0x535aabfaf9a6fbc1a04317b98885706dc6bf1650', stable: USDG, graduateAt: 386n },
  { address: '0xc3fdbe3a68ee5de461d30415a8165cf9aefe1171', symbol: 'wTSLAx', name: 'Tesla', pool: '0x6a58944eed3d2074e137eb4e94b302fe4af247a6', stable: USDC, graduateAt: 155n },
  { address: '0x943bf64d566c32a2bcd41ac92fb63c111cc9de8f', symbol: 'wAAPLx', name: 'Apple', pool: '0xfdd9f2a36645ab7a65e04b32cc23a4184728b47c', stable: USDC, graduateAt: 174n },
  { address: '0x166fbe68274b6a47e025f4ba17388c539f1fa1d0', symbol: 'wMSFTx', name: 'Microsoft', pool: '0x66187278490a70a8ac26a6e159eb045f82dbfb57', stable: USDG, graduateAt: 129n },
  { address: '0xe840946ffebcd66b7c4e95095effafadfa0d0e56', symbol: 'wMETAx', name: 'Meta', pool: '0xfad9e3c7550768fd4f34bc9cefd365cc193c0fb0', stable: USDG, graduateAt: 83n },
  { address: '0x459d3ae62b86cc6125e06260dddfd3afed24a877', symbol: 'wGMEx', name: 'GameStop', pool: '0xb666c6572e0a76d0f0739f375be3c8a6dc02f84f', stable: USDC, graduateAt: 2832n },
  { address: '0xe7e553cd128f0011777323a0b44a7b96ea1cb540', symbol: 'wSPYx', name: 'S&P 500', pool: '0x07c40850d14064d20eb0afdef9574675392f2c11', stable: USDG, graduateAt: 81n },
  { address: '0x4c1ae29c159838fc1b224636e28e086eb69101f7', symbol: 'wQQQx', name: 'Nasdaq 100', pool: '0x2bd90724ffc80ba22ec7af8cfd2b4b51ff395b04', stable: USDC, graduateAt: 88n },
  { address: '0x41333df9e7639188bbfca5522dc4844398af9f9e', symbol: 'wTCENTx', name: 'Tencent', pool: '0xc89d8b547cea7cdeaa7474e7a90b6bad01fe992f', stable: USDG, graduateAt: 1333n },
  { address: '0x076cf393e701839fc7a5832d2c68aafa235682ae', symbol: 'wXIAOx', name: 'Xiaomi', pool: '0xdc7f2f41b48cd4f482d8c900ac2fa1b5ad058417', stable: USDC, graduateAt: 19536n },
  { address: '0x4ebf5fd25b02022afad96e2fa25da54a246fded0', symbol: 'wPOPMTx', name: 'Pop Mart', pool: '0x4cd5c98fed5cc94876078cfb914f71b33a83152d', stable: USDC, graduateAt: 3296n },
] as const;

export type StockQuote = (typeof STOCK_QUOTES)[number];

/**
 * Meme coins of X Layer (ERC-20, 18 decimals, no transfer tax, no owner; source read 2026-12-31). `pool` is the
 * coin's deepest pool, against OKB: a Uniswap v2 pair or a v4 pool. Listed from about $100,000 in that pool.
 * `graduateAt` is about $60,000 in whole tokens on that day, a fixed number like the ones above. Meme prices move
 * far more than stocks, so the owner refreshes the launcher's settings from the admin page when they drift.
 */
export type MemeQuote = { address: `0x${string}`; symbol: string; name: string; graduateAt: bigint; pool: { v: 2 | 4; id: `0x${string}`; tokenIs0: boolean } };
export const MEME_QUOTES: readonly MemeQuote[] = [
  { address: '0x1ec639bd0da5b45b63f2939fc9b9bf3c36aa98bb', symbol: '量子猫', name: 'Quantum Cat', graduateAt: 13_000_000n, pool: { v: 2, id: '0x59a94ded8ad2943992a2df652d26762dbe269834', tokenIs0: true } },
];
/** Every pair that is a token with a price of its own. */
export const TOKEN_QUOTES: readonly (StockQuote | MemeQuote)[] = [...STOCK_QUOTES, ...MEME_QUOTES];
export type QuoteKind = 'native' | 'stable' | 'stock' | 'meme';

const E18 = 10n ** 18n;
const STOCK = new Map<string, StockQuote>(STOCK_QUOTES.map((s) => [s.address.toLowerCase(), s]));
const MEME = new Map<string, MemeQuote>(MEME_QUOTES.map((m) => [m.address.toLowerCase(), m]));

export const stockQuote = (quote: string): StockQuote | undefined => STOCK.get(quote.toLowerCase());
export const memeQuote = (quote: string): MemeQuote | undefined => MEME.get(quote.toLowerCase());
export const tokenQuote = (quote: string): StockQuote | MemeQuote | undefined => stockQuote(quote) ?? memeQuote(quote);
export const quoteKind = (quote: string): QuoteKind => (quote.toLowerCase() === NATIVE ? 'native' : stockQuote(quote) ? 'stock' : memeQuote(quote) ? 'meme' : 'stable');
/** USDC has 6 decimals; OKB, the stock tokens and the meme coins have 18. */
export const quoteDecimals = (quote: string): number => (quoteKind(quote) === 'stable' ? 6 : 18);
export const quoteSymbol = (quote: string): string =>
  quote.toLowerCase() === NATIVE ? 'OKB' : quote.toLowerCase() === USDC ? 'USDC' : (tokenQuote(quote)?.symbol ?? '?');
export const quoteName = (quote: string): string =>
  quote.toLowerCase() === NATIVE ? 'OKB' : quote.toLowerCase() === USDC ? 'USDC' : (tokenQuote(quote)?.name ?? '?');

/** Market cap, in raw units of the quote, at which a coin counts as graduated (about $60,000). */
export function graduateAt(quote: string): bigint | undefined {
  const q = quote.toLowerCase();
  if (q === NATIVE) return 700n * E18;
  if (q === USDC) return 60_000n * 10n ** 6n;
  const s = tokenQuote(q);
  return s ? s.graduateAt * E18 : undefined;
}

/** Dollars per whole stock token from its pool's sqrtPriceX96. Uniswap sorts the two tokens by address, so the
 *  stablecoin (6 decimals) is token0 in some pools and token1 in others. */
export function stockUsdFromSqrt(stock: { address: string; stable: string }, sqrtPriceX96: bigint): number {
  const raw = (Number(sqrtPriceX96) / 2 ** 96) ** 2; // token1 units per token0 unit
  if (!(raw > 0)) return 0;
  return stock.stable.toLowerCase() < stock.address.toLowerCase() ? 1e12 / raw : raw * 1e12;
}

const pairAbi = [{ type: 'function', name: 'getReserves', stateMutability: 'view', inputs: [], outputs: [{ type: 'uint112' }, { type: 'uint112' }, { type: 'uint32' }] }] as const;
const stateViewAbi = [{ type: 'function', name: 'getSlot0', stateMutability: 'view', inputs: [{ type: 'bytes32' }], outputs: [{ type: 'uint160' }, { type: 'int24' }, { type: 'uint24' }, { type: 'uint24' }] }] as const;
/** The one contract read that tells a meme coin's price in OKB; its result goes into `memeOkb`. */
export const memePriceRead = (m: MemeQuote) =>
  m.pool.v === 2
    ? ({ abi: pairAbi, address: m.pool.id, functionName: 'getReserves', args: [] } as const)
    : ({ abi: stateViewAbi, address: XLAYER.stateView, functionName: 'getSlot0', args: [m.pool.id] } as const);
/** OKB per whole meme coin (both have 18 decimals), from the result of `memePriceRead`. 0 = not readable. */
export function memeOkb(m: MemeQuote, result: readonly unknown[]): number {
  // token1 per token0
  const raw = m.pool.v === 2 ? Number(result[1]) / Number(result[0]) : (Number(result[0]) / 2 ** 96) ** 2;
  if (!(raw > 0) || !Number.isFinite(raw)) return 0;
  return m.pool.tokenIs0 ? raw : 1 / raw;
}

/** About one dollar of a stock token or meme coin, in raw units (from its graduation mark, so it needs no live price). */
export const tokenDollar = (s: StockQuote | MemeQuote): bigint => (s.graduateAt * E18) / 60_000n;
