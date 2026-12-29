"use client";
// Tiny data layer: one shared cache, polling that pauses while the tab is hidden, and the chain's own clock.
import { useEffect, useRef, useState, useSyncExternalStore } from "react";

type Entry = { data: unknown; error: string | null; at: number; inflight: Promise<void> | null; subs: Set<() => void> };
const store = new Map<string, Entry>();
const entry = (key: string): Entry => {
  let e = store.get(key);
  if (!e) store.set(key, (e = { data: undefined, error: null, at: 0, inflight: null, subs: new Set() }));
  return e;
};

export async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const r = await fetch(`/api/x${path}`, { ...init, cache: "no-store" });
  const j = (await r.json().catch(() => ({ error: `HTTP ${r.status}` }))) as T & { error?: string };
  if (!r.ok) throw new Error(j?.error || `HTTP ${r.status}`);
  return j;
}

function load(key: string): Promise<void> {
  const e = entry(key);
  if (e.inflight) return e.inflight;
  e.inflight = api<unknown>(key)
    .then((d) => {
      e.data = d;
      e.error = null;
    })
    .catch((err: Error) => {
      e.error = err.message;
    })
    .finally(() => {
      e.at = Date.now();
      e.inflight = null;
      e.subs.forEach((f) => f());
    });
  return e.inflight;
}

/** Re-reads a path now (after a transaction, for example). Partial keys refresh everything that starts with them. */
export function refresh(prefix: string) {
  for (const [key, e] of store) if (key.startsWith(prefix) && e.subs.size) void load(key);
}

/**
 * Live data for a path. Keeps showing the last value while a newer one loads; `null` path = disabled.
 * `every` is the poll interval in ms (0 = load once).
 */
export function useApi<T>(path: string | null, every = 0): { data: T | undefined; error: string | null; loading: boolean } {
  const [, force] = useState(0);
  const key = path ?? "";
  useEffect(() => {
    if (!path) return;
    const e = entry(path);
    const sub = () => force((n) => n + 1);
    e.subs.add(sub);
    if (Date.now() - e.at > Math.min(every || 4000, 4000)) void load(path);
    let timer: ReturnType<typeof setInterval> | null = null;
    if (every > 0) timer = setInterval(() => { if (!document.hidden) void load(path); }, every);
    const vis = () => { if (!document.hidden && every > 0 && Date.now() - e.at > every) void load(path); };
    document.addEventListener("visibilitychange", vis);
    return () => {
      e.subs.delete(sub);
      if (timer) clearInterval(timer);
      document.removeEventListener("visibilitychange", vis);
    };
  }, [path, every]);
  const e = path ? entry(key) : null;
  return { data: e?.data as T | undefined, error: e?.error ?? null, loading: !!path && e?.data === undefined && !e?.error };
}

// ---- chain clock: the indexer's latest block time, ticking locally between reads (a fork may not match the wall clock)
let offset = 0; // chain seconds minus local seconds
let clockAt = 0;
const clockSubs = new Set<() => void>();
async function syncClock() {
  try {
    const j = await api<{ chainNow: string }>("/info");
    const next = Number(j.chainNow) - Date.now() / 1000;
    // never step backwards: the indexer lags a block or two behind a fresh transaction
    if (clockAt === 0 || next > offset) offset = next;
    clockAt = Date.now();
  } catch {
    /* keep the last offset */
  }
}
let second = 0;
if (typeof window !== "undefined") {
  setInterval(() => {
    second++;
    if (!document.hidden && (clockAt === 0 || Date.now() - clockAt > 20_000)) void syncClock();
    clockSubs.forEach((f) => f());
  }, 1000);
  void syncClock();
}
export const chainNow = () => Math.floor(Date.now() / 1000 + offset);

/** Chain time in seconds, re-rendering once a second (or every `step` seconds). */
export function useNow(step = 1): number {
  const ref = useRef(0);
  return useSyncExternalStore(
    (cb) => {
      const f = () => { if (second % step === 0) cb(); };
      clockSubs.add(f);
      return () => clockSubs.delete(f);
    },
    () => (ref.current = Math.floor(chainNow() / step) * step),
    () => 0,
  );
}
