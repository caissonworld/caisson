"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { useApi } from "@/lib/app/api";
import { ago, compact, price, usd } from "@/lib/app/format";
import { useT } from "@/lib/app/i18n";
import type { Coin, MarketList, MarketRow } from "@/lib/app/types";
import { coinHref } from "../coin";
import { Ic } from "../icons";
import { logoOf } from "../MarketTicket";
import { CoinName, useLookalike } from "../Official";
import { Avatar, Btn, Change, Empty, Flash, QuoteLogo, Sk, Spark, Tabs } from "../ui";

type Tab = "all" | "caisson" | "meme" | "stock" | "major";
type Key = "price" | "h1" | "h24" | "vol" | "liq" | "mcap" | "trades" | "age";
/** One line of the table: a CAISSON coin (from our indexer) or any other token (from the market server). */
export type Line = {
  key: string; href: string; name: string; symbol: string; image: string | null; links?: Coin["links"]; tab: Exclude<Tab, "all">; caisson: boolean; listed: boolean; quote: string; via: string;
  price: number; h1: number | null; h24: number | null; vol: number; liq: number | null; mcap: number | null; buys: number; sells: number; created: number;
  /** 24 hours of prices, oldest first (empty while unknown). */
  spark: number[];
};

export const fromMarket = (r: MarketRow): Line => ({
  key: r.address, href: `/app/trade/${r.address}`, name: r.name, symbol: r.symbol, image: logoOf(r), tab: r.kind, caisson: false, listed: r.listed, quote: r.quote,
  via: r.dex.includes("v2") ? "v2" : r.dex.includes("v3") ? "v3" : r.dex.includes("v4") ? "v4" : "",
  price: r.priceUsd, h1: r.change1h, h24: r.change24h, vol: r.volume24hUsd, liq: r.liquidityUsd, mcap: r.mcapUsd ?? r.fdvUsd, buys: r.buys24h, sells: r.sells24h, created: r.createdAt, spark: [],
});
const fromCoin = (c: Coin): Line => ({
  key: c.address.toLowerCase(), href: coinHref(c.address), name: c.name, symbol: c.symbol, image: c.image, links: c.links, tab: "caisson", caisson: true, listed: false, quote: c.quoteSymbol, via: "v4",
  price: c.priceUsd, h1: null, h24: c.change24h, vol: c.volume24hUsd, liq: null, mcap: c.mcapUsd, buys: c.buys, sells: c.sells, created: Number(c.createdAt), spark: c.spark,
});

/** Seconds since 1970 on this device: market data comes from mainnet, also while the app runs on the test network. */
export function useWall(step = 5) {
  const [n, setN] = useState(0);
  useEffect(() => {
    const tick = () => setN(Math.floor(Date.now() / 1000));
    tick();
    const id = setInterval(tick, step * 1000);
    return () => clearInterval(id);
  }, [step]);
  return n;
}
export const since = (t: number, now: number) => ago(String(Math.min(t, now)), now);
export const pctOrDash = (v: number | null) => (v === null ? <span className="a-mute">–</span> : <Change value={v} />);

/** Buys against sells as one thin two-colour bar. */
export function Pressure({ buys, sells }: { buys: number; sells: number }) {
  const total = buys + sells;
  return (
    <span className="a-press" title={`${compact(buys)} / ${compact(sells)}`}>
      <b>{compact(total)}</b>
      <i style={{ "--p": total ? buys / total : 0.5 } as React.CSSProperties} data-empty={total === 0 || undefined} />
    </span>
  );
}

export function Markets() {
  const t = useT();
  const router = useRouter();
  const now = useWall(5);
  const { data: list, error } = useApi<MarketList>("/market/tokens", 5000);
  const { data: coins } = useApi<Coin[]>("/coins?sort=mcap&limit=200", 8000);
  const { data: lines } = useApi<Record<string, number[]>>("/market/sparks", 60_000);
  const [tab, setTab] = useState<Tab>("all");
  const [q, setQ] = useState("");
  const [late, setLate] = useState("");
  const [small, setSmall] = useState(false);
  const [limit, setLimit] = useState(60);
  const [sort, setSort] = useState<{ key: Key; desc: boolean }>({ key: "vol", desc: true });
  useEffect(() => {
    const id = setTimeout(() => setLate(q.trim()), 260);
    return () => clearTimeout(id);
  }, [q]);
  const { data: found } = useApi<MarketRow[]>(late.length >= 2 ? `/market/search?q=${encodeURIComponent(late.slice(0, 60))}` : null);

  const all = useMemo(() => {
    const ours = (coins ?? []).map(fromCoin);
    const mine = new Set(ours.map((x) => x.key));
    const map = new Map<string, Line>();
    for (const r of [...(list?.tokens ?? []), ...(found ?? [])]) if (!mine.has(r.address)) map.set(r.address, { ...fromMarket(r), spark: lines?.[r.address] ?? [] });
    return [...ours, ...map.values()];
  }, [list, coins, found, lines]);
  const count = (k: Tab) => (k === "all" ? all.length : all.filter((x) => x.tab === k).length);
  const val = (x: Line, k: Key) => (k === "price" ? x.price : k === "h1" ? x.h1 ?? -1e9 : k === "h24" ? x.h24 ?? -1e9 : k === "vol" ? x.vol : k === "liq" ? x.liq ?? 0 : k === "mcap" ? x.mcap ?? 0 : k === "trades" ? x.buys + x.sells : x.created);
  const rows = useMemo(() => {
    const s = q.trim().toLowerCase();
    return all
      .filter((x) => (tab === "all" || x.tab === tab) && (!s || x.name.toLowerCase().includes(s) || x.symbol.toLowerCase().includes(s) || x.key === s))
      .filter((x) => small || s || x.caisson || x.liq === null || x.liq >= 1000)
      .sort((a, b) => (val(a, sort.key) - val(b, sort.key)) * (sort.desc ? -1 : 1));
  }, [all, tab, q, small, sort]);
  const hiddenSmall = small ? 0 : all.filter((x) => (tab === "all" || x.tab === tab) && !x.caisson && x.liq !== null && x.liq < 1000).length;

  const lookalike = useLookalike();
  const movers = useMemo(() => {
    const fair = all.filter((x) => !lookalike({ address: x.key, name: x.name, symbol: x.symbol, links: x.links }));
    const deep = fair.filter((x) => !x.caisson && x.tab === "meme" && (x.liq ?? 0) >= 5000);
    const top = (arr: Line[], f: (x: Line) => number) => [...arr].sort((a, b) => f(b) - f(a))[0];
    return [
      { label: t("Top gainer, 24h"), x: top(deep, (x) => x.h24 ?? -1e9) },
      { label: t("Most traded, 24h"), x: top(deep, (x) => x.vol) },
      { label: t("New pair"), x: top(fair.filter((x) => !x.caisson && x.tab === "meme" && (x.liq ?? 0) >= 1000), (x) => x.created) },
      { label: t("Hot on CAISSON"), x: top(fair.filter((x) => x.caisson), (x) => x.vol) },
    ];
  }, [all, t, lookalike]);
  const volume = useMemo(() => (list?.tokens ?? []).filter((r) => r.kind !== "major").reduce((n, r) => n + r.volume24hUsd, 0), [list]);

  const Th = ({ k, children }: { k: Key; children: string }) => (
    <th>
      <button type="button" aria-pressed={sort.key === k} onClick={() => setSort((s) => ({ key: k, desc: s.key === k ? !s.desc : true }))}>
        {children}{sort.key === k ? <Ic n={sort.desc ? "down" : "up"} /> : null}
      </button>
    </th>
  );
  const ready = !!list || !!error;
  return (
    <div className="a-page">
      <div className="a-pagehead">
        <div>
          <h1 className="a-h1">{t("Trade")}</h1>
          <p className="a-sub">{t("Every token on X Layer in one place. Coins launched here have no fee on top of their own tax; everything else costs 0.5%.")}</p>
        </div>
        <span className="a-inwrap" style={{ width: "min(100%,340px)" }}>
          <span className="a-pre"><Ic n="search" /></span>
          <input className="a-input" value={q} placeholder={t("Name, ticker or address")} aria-label={t("Search")} onChange={(e) => { setQ(e.target.value); setLimit(60); }} onKeyDown={(e) => { if (e.key === "Enter" && /^0x[0-9a-fA-F]{40}$/.test(q.trim())) router.push(`/app/trade/${q.trim().toLowerCase()}`); }} />
        </span>
      </div>

      <div className="a-boostrow a-movers">
        {ready && all.length ? movers.map((m) => m.x ? (
          <Link key={m.label} href={m.x.href} className="a-boostslot" style={{ background: "#fff", boxShadow: "0 0 0 1px var(--a-line)" }}>
            <Avatar src={m.x.image} size={44} />
            <div className="a-grow">
              <small style={{ fontFamily: "var(--sans)" }}>{m.label}</small>
              <CoinName c={{ address: m.x.key, name: m.x.name }} />
            </div>
            <div className="a-timer"><div>{usd(m.x.mcap)}</div>{pctOrDash(m.x.h24)}</div>
          </Link>
        ) : null) : Array.from({ length: 4 }, (_, k) => <Sk key={k} h={76} r={20} />)}
      </div>

      <div className="a-toolbar">
        <Tabs<Tab>
          label={t("Filter")}
          value={tab}
          onChange={(v) => { setTab(v); setLimit(60); }}
          items={[
            { value: "all", label: t("All X Layer"), count: count("all") },
            { value: "caisson", label: "CAISSON", count: count("caisson") },
            { value: "meme", label: t("Memes"), count: count("meme") },
            { value: "stock", label: t("Stocks"), count: count("stock") },
            { value: "major", label: t("Majors"), count: count("major") },
          ]}
        />
        <div className="a-right">
          {list ? <span className="a-pill" data-tone="line"><i className="a-dot" data-live={list.live || undefined} style={list.live ? undefined : { background: "var(--a-mute)" }} />{list.live ? t("Live from the chain") : t("Reconnecting")}</span> : null}
          {volume > 0 ? <span className="a-pill" data-tone="line">{t("24h volume")} <b className="a-mono">{usd(volume)}</b></span> : null}
          <button type="button" className="a-pill" data-tone={small ? "ink" : "line"} aria-pressed={small} onClick={() => setSmall(!small)}>{t("Show pools under $1K")}{!small && hiddenSmall ? ` (${hiddenSmall})` : ""}</button>
        </div>
      </div>

      {!ready ? <Sk h={520} r={20} /> : rows.length === 0 ? (
        <Empty title={t("Nothing matches")}>{/^0x[0-9a-fA-F]{40}$/.test(q.trim()) ? <Btn kind="dark" href={`/app/trade/${q.trim().toLowerCase()}`}>{t("Open this token")}</Btn> : t("Try another name, or paste the token's address.")}</Empty>
      ) : (
        <div className="a-tablewrap">
          <table className="a-table a-mk">
            <thead>
              <tr>
                <th>{t("Token")}</th>
                <Th k="price">{t("Price")}</Th>
                <Th k="h1">{t("1h")}</Th>
                <Th k="h24">{t("24h")}</Th>
                <Th k="vol">{t("24h volume")}</Th>
                <Th k="liq">{t("Liquidity")}</Th>
                <Th k="mcap">{t("Market cap")}</Th>
                <Th k="trades">{t("24h trades")}</Th>
                <Th k="age">{t("Age")}</Th>
                <th aria-label={t("Trade")} />
              </tr>
            </thead>
            <tbody>
              {rows.slice(0, limit).map((x, i) => (
                <tr key={x.key} data-href onClick={() => router.push(x.href)}>
                  <td>
                    <Link href={x.href} className="a-cellcoin" onClick={(e) => e.stopPropagation()}>
                      <span className="a-rank">{i + 1}</span>
                      <Avatar src={x.image} size={34} />
                      <span className="a-cellname">
                        <CoinName c={{ address: x.key, name: x.name }} max={190} />
                        <small className="a-row" style={{ gap: 4 }}>
                          {x.quote === "OKB" || x.quote === "USDC" ? <QuoteLogo symbol={x.quote} /> : null}<span className="a-trunc" style={{ maxWidth: 110 }}>{x.caisson ? "$" : ""}{x.symbol}</span>
                          {x.caisson && !lookalike({ address: x.key, name: x.name, symbol: x.symbol, links: x.links }) ? <span className="a-pill" data-tone="lime" style={{ height: 16, padding: "0 5px", fontSize: 10 }}>CAISSON</span> : x.tab === "stock" ? <span className="a-pill" style={{ height: 16, padding: "0 5px", fontSize: 10 }}>{t("Stock")}</span> : null}
                        </small>
                      </span>
                      <Spark data={x.spark} up={(x.h24 ?? (x.spark.length > 1 ? x.spark.at(-1)! - x.spark[0]! : 0)) >= 0} calm={0.012} fill />
                    </Link>
                  </td>
                  <td><Flash value={x.price}>{price(x.price)}</Flash></td>
                  <td>{pctOrDash(x.h1)}</td>
                  <td>{pctOrDash(x.h24)}</td>
                  <td>{usd(x.vol)}</td>
                  <td>{x.liq === null ? <span className="a-row" style={{ justifyContent: "flex-end", gap: 4 }} title={t("Locked forever")}><Ic n="lock" />{t("Locked")}</span> : usd(x.liq)}</td>
                  <td>{usd(x.mcap)}</td>
                  <td><Pressure buys={x.buys} sells={x.sells} /></td>
                  <td>{now && x.created ? since(x.created, now) : "–"}</td>
                  <td><span className="a-btn" data-kind="soft" data-size="s">{t("Trade")}</span></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {rows.length > limit ? <div style={{ display: "flex", justifyContent: "center" }}><Btn kind="line" onClick={() => setLimit((n) => n + 60)}>{t("Show more")}</Btn></div> : null}
      <p className="a-hint">{t("Anyone can create a token with any name, so check the address before you buy. Trades go through the official Uniswap Universal Router and you always sign in your own wallet. History from GeckoTerminal, live prices read from X Layer.")}</p>
    </div>
  );
}
