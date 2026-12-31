/** One line on the earnings tape: a trade and the tax it paid. */
export type TapeItem = {
  img: string | null; // coin picture; null = neutral glyph
  sym: string;
  buy: boolean;
  amt: string; // trade size in the quote asset
  quote: string; // its symbol: OKB, USDC, a stock token or a meme coin
  fee: string; // tax paid in the quote asset
};

/** [coin image, ticker, buy?, amount, quote, tax %] — illustration only, shown with an "Example" label. */
const RAW: [string, string, boolean, number, "OKB" | "USDC", number][] = [
  ["tide", "TIDE", true, 0.42, "OKB", 2], ["koi", "KOI", true, 0.25, "OKB", 3], ["tora", "TORA", false, 120, "USDC", 5],
  ["tsuru", "TSURU", true, 1.8, "OKB", 1], ["neko", "NEKO", true, 64, "USDC", 4], ["koi", "KOI", false, 0.6, "OKB", 3],
  ["tide", "TIDE", true, 250, "USDC", 2], ["tora", "TORA", true, 0.9, "OKB", 5], ["neko", "NEKO", false, 0.33, "OKB", 4],
  ["tsuru", "TSURU", true, 38, "USDC", 1],
];

/** Amounts in a meme coin run into the thousands: 21.4K, 1.20M. */
const big = (n: number) => (n >= 1e6 ? `${(n / 1e6).toFixed(2)}M` : `${(n / 1e3).toFixed(1)}K`);
export const fmtAmt = (q: string, n: number) => n >= 1000 ? big(n) : n.toFixed(q !== "USDC" && n < 0.01 ? 4 : 2);
export const fmtFee = (q: string, n: number) => n >= 1000 ? big(n) : n.toFixed(q === "USDC" || n >= 100 ? 2 : 4);

export const EXAMPLE_TAPE: TapeItem[] = RAW.map(([img, sym, buy, amt, quote, tax]) => ({
  img: `/assets/coins/${img}.jpg`,
  sym,
  buy,
  amt: fmtAmt(quote, amt),
  quote,
  fee: fmtFee(quote, (amt * tax) / 100),
}));
