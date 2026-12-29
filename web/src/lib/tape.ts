/** One line on the earnings tape: a trade and the tax it paid. */
export type TapeItem = {
  img: string | null; // coin picture; null = neutral glyph
  sym: string;
  buy: boolean;
  amt: string; // trade size in the quote asset
  quote: "okb" | "usdc";
  fee: string; // tax paid in the quote asset
};

/** [coin image, ticker, buy?, amount, quote, tax %] — illustration only, shown with an "Example" label. */
const RAW: [string, string, boolean, number, "okb" | "usdc", number][] = [
  ["tide", "TIDE", true, 0.42, "okb", 2], ["koi", "KOI", true, 0.25, "okb", 3], ["tora", "TORA", false, 120, "usdc", 5],
  ["tsuru", "TSURU", true, 1.8, "okb", 1], ["neko", "NEKO", true, 64, "usdc", 4], ["koi", "KOI", false, 0.6, "okb", 3],
  ["tide", "TIDE", true, 250, "usdc", 2], ["tora", "TORA", true, 0.9, "okb", 5], ["neko", "NEKO", false, 0.33, "okb", 4],
  ["tsuru", "TSURU", true, 38, "usdc", 1],
];

export const fmtAmt = (q: "okb" | "usdc", n: number) => (q === "okb" ? n.toFixed(n < 0.01 ? 4 : 2) : n.toFixed(2));
export const fmtFee = (q: "okb" | "usdc", n: number) => (q === "okb" ? n.toFixed(4) : n.toFixed(2));

export const EXAMPLE_TAPE: TapeItem[] = RAW.map(([img, sym, buy, amt, quote, tax]) => ({
  img: `/assets/coins/${img}.jpg`,
  sym,
  buy,
  amt: fmtAmt(quote, amt),
  quote,
  fee: fmtFee(quote, (amt * tax) / 100),
}));
