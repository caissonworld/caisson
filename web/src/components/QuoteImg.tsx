"use client";
import { quoteLogo } from "@/lib/app/quotes";

const ISSUER = "/assets/logos/xstocks.png";
const swap = (el: HTMLImageElement) => { if (!el.src.endsWith(ISSUER)) el.src = ISSUER; };

/** Logo of the asset a coin is priced in. A stock logo that does not load falls back to its issuer's (xStocks). */
export function QuoteImg({ symbol }: { symbol: string }) {
  // the picture may fail before React is listening, so a finished but empty picture is checked once on mount
  return <img src={quoteLogo(symbol)} alt="" decoding="async" ref={(el) => { if (el?.complete && !el.naturalWidth) swap(el); }} onError={(e) => swap(e.currentTarget)} />;
}
