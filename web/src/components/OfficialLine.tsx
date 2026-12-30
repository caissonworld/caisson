"use client";
// One line about CAISSON's own coin, shown in the landing footer and the app footer. Hidden until an address is confirmed.
import NextLink from "next/link";
import { useState } from "react";
import { OFFICIAL_COIN, OFFICIAL_NAME } from "@/lib/app/official";
import { GoldCheck } from "./GoldCheck";
import { useLang } from "./Lang";

const TEXT = {
  en: { label: "Official CAISSON coin", copy: "Copy official address", done: "Copied" },
  zh: { label: "CAISSON 官方代币", copy: "复制官方地址", done: "已复制" },
} as const;

export function OfficialLine() {
  const { lang } = useLang();
  const s = TEXT[lang === "zh" ? "zh" : "en"];
  const [done, setDone] = useState(false);
  if (!OFFICIAL_COIN) return null;
  const a = OFFICIAL_COIN;
  return (
    <div className="of-line">
      <span className="of-who"><GoldCheck />{s.label}</span>
      {OFFICIAL_NAME ? <NextLink href={`/app/coin/${a.toLowerCase()}`}>{OFFICIAL_NAME}</NextLink> : null}
      <button
        type="button"
        aria-label={done ? s.done : s.copy}
        onClick={() => void navigator.clipboard?.writeText(a).then(() => { setDone(true); setTimeout(() => setDone(false), 1600); })}
      >
        <code>{a}</code>
        <svg viewBox="0 0 16 16" aria-hidden="true" data-done={done || undefined}>
          {done ? <path d="M3.5 8.5l3 3 6-7" /> : <><rect x="5.5" y="5.5" width="8" height="8" rx="1.8" /><path d="M3 10.5V4a1.5 1.5 0 0 1 1.5-1.5H10" /></>}
        </svg>
      </button>
    </div>
  );
}
