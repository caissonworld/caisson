"use client";
import { useSyncExternalStore } from "react";
import { XL } from "@/lib/app/chain";
import { Ic } from "./icons";

export type ToastKind = "wallet" | "pending" | "ok" | "fail" | "info";
export type Toast = { id: number; kind: ToastKind; title: string; text?: string; hash?: string; leaving?: boolean };

let list: Toast[] = [];
let seq = 0;
const subs = new Set<() => void>();
const emit = () => subs.forEach((f) => f());
const timers = new Map<number, ReturnType<typeof setTimeout>>();

function dismiss(id: number) {
  list = list.map((t) => (t.id === id ? { ...t, leaving: true } : t));
  emit();
  setTimeout(() => {
    list = list.filter((t) => t.id !== id);
    emit();
  }, 220);
}

/** Shows a toast, or updates the one with `id`. Finished states leave by themselves. */
export function toast(t: Omit<Toast, "id"> & { id?: number }): number {
  const id = t.id ?? ++seq;
  const next: Toast = { ...t, id, leaving: false };
  list = list.some((x) => x.id === id) ? list.map((x) => (x.id === id ? next : x)) : [...list.slice(-3), next];
  emit();
  const old = timers.get(id);
  if (old) clearTimeout(old);
  if (t.kind === "ok" || t.kind === "fail" || t.kind === "info") timers.set(id, setTimeout(() => dismiss(id), t.kind === "fail" ? 7000 : 4500));
  return id;
}

export function Toaster() {
  const items = useSyncExternalStore((cb) => (subs.add(cb), () => subs.delete(cb)), () => list, () => list);
  return (
    <div className="a-toasts" role="status" aria-live="polite">
      {items.map((t) => (
        <div key={t.id} className="a-toast" data-kind={t.kind} data-leaving={t.leaving || undefined}>
          <span className="a-toast-ic">
            {t.kind === "wallet" || t.kind === "pending" ? <i className="a-spin" /> : <Ic n={t.kind === "ok" ? "check" : t.kind === "fail" ? "x" : "info"} />}
          </span>
          <div className="a-toast-body">
            <b>{t.title}</b>
            {t.text ? <span>{t.text}</span> : null}
            {t.hash ? (
              <a href={`${XL.explorer}/tx/${t.hash}`} target="_blank" rel="noreferrer">
                {t.hash.slice(0, 10)}… <Ic n="ext" />
              </a>
            ) : null}
          </div>
          <button type="button" className="a-toast-x" aria-label="Dismiss" onClick={() => dismiss(t.id)}>
            <Ic n="x" />
          </button>
        </div>
      ))}
    </div>
  );
}
