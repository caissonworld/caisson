"use client";
import { useMemo, useState } from "react";
import { useApi } from "@/lib/app/api";
import { useT } from "@/lib/app/i18n";
import type { Coin } from "@/lib/app/types";
import { CoinCard, CoinCardSk, CoinTable } from "../coin";
import { Ic } from "../icons";
import { Btn, Empty, Select, Tabs } from "../ui";

type Filter = "all" | "early" | "graduated" | "dividend" | "boosted";
type Sort = "trending" | "new" | "mcap" | "volume" | "ath";

export function Explore() {
  const t = useT();
  const [q, setQ] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  const [sort, setSort] = useState<Sort>("trending");
  const [quote, setQuote] = useState<"all" | "okb" | "usdc" | "stock" | "meme">("all");
  const [cat, setCat] = useState<"all" | "meme" | "ai" | "defi" | "other">("all");
  const [view, setView] = useState<"grid" | "rows">("grid");
  const [limit, setLimit] = useState(48);
  const query = q.trim();
  const path = `/coins?sort=${sort}&filter=${filter}&limit=${limit}${quote === "all" ? "" : `&quote=${quote}`}${query ? `&q=${encodeURIComponent(query)}` : ""}`;
  const { data } = useApi<Coin[]>(path, 10000);
  const coins = useMemo(() => (data ?? []).filter((c) => cat === "all" || (c.category || "other") === cat), [data, cat]);
  return (
    <div className="a-page">
      <div className="a-pagehead">
        <div>
          <h1 className="a-h1">{t("Explore")}</h1>
          <p className="a-sub">{t("Every coin launched on CAISSON. Each one trades in its own locked Uniswap v4 pool.")}</p>
        </div>
        <span className="a-inwrap" style={{ width: "min(100%,340px)" }}>
          <span className="a-pre"><Ic n="search" /></span>
          <input className="a-input" value={q} placeholder={t("Name, ticker or address")} aria-label={t("Search")} onChange={(e) => { setQ(e.target.value); setLimit(48); }} />
        </span>
      </div>
      <div className="a-toolbar">
        <Tabs<Filter>
          label={t("Filter")}
          value={filter}
          onChange={(v) => { setFilter(v); setLimit(48); }}
          items={[
            { value: "all", label: t("All") },
            { value: "early", label: t("Early") },
            { value: "graduated", label: t("Graduated") },
            { value: "dividend", label: t("Dividend") },
            { value: "boosted", label: <><Ic n="bolt" />{t("Boosted")}</> },
          ]}
        />
        <div className="a-right">
          <Select value={cat} onChange={setCat} prefix={t("Category")} options={[{ value: "all", label: t("All") }, { value: "meme", label: t("Meme") }, { value: "ai", label: "AI" }, { value: "defi", label: "DeFi" }, { value: "other", label: t("Other") }]} />
          <Select value={quote} onChange={setQuote} prefix={t("Pair")} options={[{ value: "all", label: t("All") }, { value: "okb", label: "OKB" }, { value: "usdc", label: "USDC" }, { value: "stock", label: t("Stocks") }, { value: "meme", label: t("Meme coins") }]} />
          <Select value={sort} onChange={setSort} prefix={t("Sort")} align="right" options={[{ value: "trending", label: t("Trending") }, { value: "new", label: t("Newest") }, { value: "mcap", label: t("Market cap") }, { value: "volume", label: t("Volume") }, { value: "ath", label: t("All-time high") }]} />
          <div className="a-viewtog" role="group" aria-label={t("View")}>
            <button type="button" aria-pressed={view === "grid"} aria-label={t("Cards")} onClick={() => setView("grid")}><Ic n="grid" /></button>
            <button type="button" aria-pressed={view === "rows"} aria-label={t("Table")} onClick={() => setView("rows")}><Ic n="rows" /></button>
          </div>
        </div>
      </div>
      {!data ? (
        <div className="a-cards">{Array.from({ length: 8 }, (_, k) => <CoinCardSk key={k} />)}</div>
      ) : coins.length === 0 ? (
        <Empty title={t("Nothing matches")}>{t("Try another filter, or launch it yourself.")}<Btn kind="primary" href="/app/launch">{t("Launch a coin")}</Btn></Empty>
      ) : view === "grid" ? (
        <div className="a-cards">{coins.map((c) => <CoinCard key={c.address} c={c} />)}</div>
      ) : (
        <CoinTable coins={coins} />
      )}
      {data && data.length >= limit ? <div style={{ display: "flex", justifyContent: "center" }}><Btn kind="line" onClick={() => setLimit((n) => Math.min(200, n + 48))}>{t("Show more")}</Btn></div> : null}
    </div>
  );
}
