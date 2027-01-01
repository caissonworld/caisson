"use client";
import { useEffect, useRef, useState } from "react";
import { T } from "./Lang";

type Item = { name: string; logo: string; glyph?: boolean; soon?: boolean };
const L = "/assets/logos/", N = L + "nets/";
/** Only what CAISSON really uses today; planned pieces carry a "Soon" tag. */
const ITEMS: Item[] = [
  { name: "X Layer", logo: L + "xlayer.png" },
  { name: "OKB", logo: L + "okb.png" },
  { name: "USDC", logo: L + "usdc.svg" },
  { name: "Uniswap v4", logo: L + "uniswap.svg", glyph: true },
  { name: "Ethereum", logo: N + "eth.svg" },
  { name: "Base", logo: N + "base.svg" },
  { name: "BNB Chain", logo: N + "bnb.svg" },
  { name: "Arbitrum", logo: N + "arbitrum.svg" },
  { name: "OKX Wallet", logo: L + "okx-wallet.svg" },
  { name: "Rabby", logo: L + "rabby.svg", glyph: true },
  { name: "MetaMask", logo: L + "metamask.svg", glyph: true },
  { name: "GeckoTerminal", logo: L + "geckoterminal.png" },
  { name: "Sourcify", logo: L + "sourcify.svg" },
  { name: "OKLink", logo: L + "oklink.png" },
  { name: "xStocks", logo: L + "xstocks.png", soon: true },
  { name: "OKX DEX", logo: L + "okx.svg", soon: true },
];

/** Between the hero and section 2: a slow running line of everyone CAISSON is built with. */
export function BuiltWith({ stocks }: { stocks: boolean }) {
  const ref = useRef<HTMLElement>(null);
  const [run, setRun] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el || window.matchMedia("(prefers-reduced-motion: reduce)").matches || !("IntersectionObserver" in window)) return;
    const io = new IntersectionObserver((es) => setRun(es[0].isIntersecting));
    io.observe(el);
    return () => io.disconnect();
  }, []);
  const list = (copy: number) => (
    <ul aria-hidden={copy > 0 || undefined}>
      {ITEMS.map((it) => (
        <li key={`${copy}-${it.name}`}>
          <img className={it.glyph ? "g" : undefined} src={it.logo} alt="" width={40} height={40} />
          <b>{it.name}</b>
          {it.soon && !(stocks && it.name === "xStocks") && <em><T k="bw.soon" /></em>}
        </li>
      ))}
    </ul>
  );
  return (
    <section className="built" id="built" ref={ref} data-run={run ? "" : undefined}>
      <p className="built-label"><T k="bw.label" /></p>
      <div className="marq">
        <div className="marq-track">{list(0)}{list(1)}</div>
      </div>
    </section>
  );
}
