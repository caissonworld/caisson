// Number and time formatting shared by every app screen.
import { isNative, quoteDecimals, quoteSymbol } from "./quotes";

export { isNative, quoteDecimals, quoteSymbol };
/** Dollars per whole unit of a coin's pair asset: the API sends it with every coin; OKB and USDC also work without. */
export const quoteUsdOf = (c: { quote: string; quoteUsd?: number }, okbUsd: number) => c.quoteUsd ?? (isNative(c.quote) ? okbUsd : 1);

/** Raw integer string -> number of whole units (display only; never used for amounts sent on chain). */
export function units(raw: string | bigint | null | undefined, decimals: number): number {
  if (raw === null || raw === undefined || raw === "") return 0;
  try {
    const v = typeof raw === "bigint" ? raw : BigInt(raw);
    const base = 10n ** BigInt(decimals);
    return Number(v / base) + Number(v % base) / Number(base);
  } catch {
    return 0;
  }
}

const SUB = "₀₁₂₃₄₅₆₇₈₉";
const sub = (n: number) => String(n).split("").map((d) => SUB[Number(d)]).join("");

/** $1.23M, $45.2K, $812, $4.07, $0.42 */
/** A dollar amount in everyday form: $0.90, $2.10; smaller ones keep their digits. */
export const cents = (n: number) => (n >= 0.1 ? `$${n.toFixed(2)}` : usd(n, { compact: false }));
export function usd(n: number | null | undefined, opts: { compact?: boolean } = {}): string {
  if (n === null || n === undefined || !Number.isFinite(n)) return "–";
  const a = Math.abs(n);
  const sign = n < 0 ? "-" : "";
  if (opts.compact !== false) {
    if (a >= 1e9) return `${sign}$${(a / 1e9).toFixed(2)}B`;
    if (a >= 1e6) return `${sign}$${(a / 1e6).toFixed(2)}M`;
    if (a >= 1e4) return `${sign}$${(a / 1e3).toFixed(1)}K`;
  }
  if (a >= 100) return `${sign}$${a.toLocaleString("en-US", { maximumFractionDigits: 0 })}`;
  if (a >= 1) return `${sign}$${a.toFixed(2)}`;
  if (a === 0) return "$0";
  if (a >= 0.01) return `${sign}$${a.toFixed(3)}`;
  return `${sign}$${small(a)}`;
}

/** Tiny prices as 0.0₅4213 (five zeros, then the digits) so they stay readable in a narrow column. */
export function small(a: number): string {
  if (a === 0) return "0";
  if (a >= 0.001) return a.toFixed(5);
  const exp = Math.floor(Math.log10(a));
  const zeros = -exp - 1;
  const digits = Math.round(a * 10 ** (zeros + 4)).toString().padStart(4, "0").slice(0, 4);
  return `0.0${sub(zeros)}${digits}`;
}

export const price = (n: number | null | undefined) => (n === null || n === undefined || !Number.isFinite(n) ? "–" : n >= 1 ? `$${n.toFixed(2)}` : `$${small(n)}`);

/** 1.2M, 34.5K, 812 */
export function compact(n: number): string {
  const a = Math.abs(n);
  if (a >= 1e9) return `${(n / 1e9).toFixed(2)}B`;
  if (a >= 1e6) return `${(n / 1e6).toFixed(2)}M`;
  if (a >= 1e4) return `${(n / 1e3).toFixed(1)}K`;
  if (a >= 100) return n.toLocaleString("en-US", { maximumFractionDigits: 0 });
  return n.toLocaleString("en-US", { maximumFractionDigits: 2 });
}

/** A quote amount: 1.25 OKB, 0.0031 OKB, 42.50 USDC, 0.35 wNVDAx. */
export function amount(n: number, symbol?: string): string {
  const a = Math.abs(n);
  const s = a === 0 ? "0" : a >= 1000 ? compact(n) : a >= 1 ? n.toFixed(2) : a >= 0.001 ? n.toFixed(4) : n.toPrecision(2);
  return symbol ? `${s} ${symbol}` : s;
}
export const quoteAmount = (raw: string | bigint | null | undefined, quote: string, withSymbol = true) =>
  amount(units(raw, quoteDecimals(quote)), withSymbol ? quoteSymbol(quote) : undefined);
export const tokens = (raw: string | bigint | null | undefined) => compact(units(raw, 18));

export const pct = (n: number, digits = 1) => `${n >= 0 ? "+" : ""}${Math.abs(n) >= 1000 ? Math.round(n).toLocaleString("en-US") : n.toFixed(digits)}%`;
export const bps = (n: number) => `${(n / 100).toFixed(n % 100 === 0 ? 0 : 2)}%`;
export const short = (a: string | null | undefined, head = 6, tail = 4) => (a ? `${a.slice(0, head)}…${a.slice(-tail)}` : "–");

/** "now", "42s", "7m", "3h", "2d" (and "in 5m" for the future). */
export function ago(ts: number | string, now: number): string {
  const d = now - Number(ts);
  const a = Math.abs(d);
  const s = a < 5 ? "now" : a < 60 ? `${Math.floor(a)}s` : a < 3600 ? `${Math.floor(a / 60)}m` : a < 86400 ? `${Math.floor(a / 3600)}h` : `${Math.floor(a / 86400)}d`;
  return d < -5 ? `in ${s}` : s;
}
/** 01:23:45 or 12:07 countdown. */
export function clock(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), ss = s % 60;
  const p = (n: number) => String(n).padStart(2, "0");
  return h > 0 ? `${h}:${p(m)}:${p(ss)}` : `${p(m)}:${p(ss)}`;
}
export const dateTime = (ts: number | string) => new Date(Number(ts) * 1000).toLocaleString("en-GB", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" });
