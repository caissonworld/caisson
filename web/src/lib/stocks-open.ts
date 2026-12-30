"use client";
import { useEffect, useState } from "react";

/** True once the launcher allows at least one tokenised stock as a pair (read through our indexer), so the landing
 *  never promises a pair that cannot be launched yet. */
export function useStocksOpen(): boolean {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    let alive = true;
    fetch("/api/x/terms")
      .then((r) => r.json())
      .then((j: { quotes?: { kind?: string; enabled?: boolean }[] }) => { if (alive) setOpen(!!j.quotes?.some((q) => q.kind === "stock" && q.enabled)); })
      .catch(() => {});
    return () => { alive = false; };
  }, []);
  return open;
}
