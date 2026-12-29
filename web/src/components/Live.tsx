"use client";
import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { OKB_FALLBACK, OKB_TICKER, XLAYER_RPC } from "@/lib/config";

type Live = { block: number | null; okb: number | null; beat: number };
const LiveCtx = createContext<Live>({ block: null, okb: null, beat: 0 });

/** X Layer block height (every 4 s) and the OKB price (every 30 s), from public endpoints. */
export function LiveProvider({ children }: { children: ReactNode }) {
  const [s, setS] = useState<Live>({ block: null, okb: null, beat: 0 });
  useEffect(() => {
    let alive = true;
    const getBlock = () => {
      if (document.hidden) return;
      fetch(XLAYER_RPC, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "eth_blockNumber", params: [] }),
      })
        .then((r) => r.json())
        .then((j: { result?: string }) => {
          const n = parseInt(j.result ?? "", 16);
          if (alive && n > 0) setS((p) => (p.block === n ? p : { ...p, block: n, beat: p.beat + 1 }));
        })
        .catch(() => {});
    };
    const getOkb = () => {
      if (document.hidden) return;
      fetch(OKB_TICKER)
        .then((r) => r.json())
        .then((j: { data?: { last?: string }[] }) => {
          const p = parseFloat(j?.data?.[0]?.last ?? "");
          if (alive && p > 0) setS((o) => ({ ...o, okb: p }));
        })
        .catch(() => {});
    };
    getBlock();
    getOkb();
    const a = setInterval(getBlock, 4000);
    const b = setInterval(getOkb, 30000);
    const vis = () => {
      if (!document.hidden) { getBlock(); getOkb(); }
    };
    document.addEventListener("visibilitychange", vis);
    return () => {
      alive = false;
      clearInterval(a);
      clearInterval(b);
      document.removeEventListener("visibilitychange", vis);
    };
  }, []);
  return <LiveCtx.Provider value={s}>{children}</LiveCtx.Provider>;
}

export const useLive = () => useContext(LiveCtx);
export const okbOr = (okb: number | null) => okb ?? OKB_FALLBACK;

export function LiveBlock() {
  const { block } = useLive();
  return <>{block ? block.toLocaleString("en-US") : "…"}</>;
}

export function LiveOkb() {
  const { okb } = useLive();
  return <>{okb ? "$" + okb.toFixed(2) : "…"}</>;
}

export function OkbUsd({ amount }: { amount: number }) {
  const { okb } = useLive();
  return <>{"≈ $" + (amount * okbOr(okb)).toFixed(2)}</>;
}

/** A dot that pulses once per new block (remounting restarts the CSS animation). */
export function Beat() {
  const { beat } = useLive();
  return <i key={beat} className={beat > 1 ? "beat" : undefined} />;
}
