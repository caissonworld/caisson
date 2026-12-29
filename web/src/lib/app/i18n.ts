"use client";
// App strings. English is written in place: t("Launch a coin"). 中文 lives in ./zh.ts, keyed by the English text;
// anything missing there falls back to English. Values in {braces} are filled from the second argument.
import { useCallback } from "react";
import { useLang } from "@/components/Lang";
import { ZH } from "./zh";

export type TFn = (s: string, vars?: Record<string, string | number>) => string;

export function useT(): TFn {
  const { lang } = useLang();
  return useCallback(
    (s, vars) => {
      let out = lang === "zh" ? (ZH[s] ?? s) : s;
      if (vars) for (const k in vars) out = out.replaceAll(`{${k}}`, String(vars[k]));
      return out;
    },
    [lang],
  );
}

/** "1 coin" / "{n} coins": pass the singular and plural English strings (中文 has one form for both). */
export const plural = (t: TFn, n: number, one: string, many: string) => t(n === 1 ? one : many, { n: n.toLocaleString("en-US") });

/** For code outside React (toasts raised by the wallet layer): translates by the page's current language. */
export const trNow: TFn = (s, vars) => {
  let out = typeof document !== "undefined" && document.documentElement.lang.startsWith("zh") ? (ZH[s] ?? s) : s;
  if (vars) for (const k in vars) out = out.replaceAll(`{${k}}`, String(vars[k]));
  return out;
};
