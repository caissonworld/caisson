"use client";
import Link from "next/link";
import { useMemo, useState, type CSSProperties } from "react";
import { useApi, useNow } from "@/lib/app/api";
import { XL } from "@/lib/app/chain";
import { amount as fmtAmount, bps, clock, compact, dateTime, quoteAmount, quoteDecimals, quoteSymbol, short, units, usd } from "@/lib/app/format";
import { plural, useT } from "@/lib/app/i18n";
import type { Boosts, Coin, Leaderboard as LB, Stats, Terms } from "@/lib/app/types";
import { Aura } from "../Aura";
import { BoostBuy, planLabel } from "../Boost";
import { coinHref } from "../coin";
import { OfficialBadge } from "../Official";
import { Ic } from "../icons";
import { Spotlight } from "../Spotlight";
import { Addr, Avatar, Btn, Copy, CountUp, Empty, Jazz, Progress, QuoteLogo, Select, Sk, Tabs } from "../ui";
import { useWallet } from "../wallet";

// ------------------------------------------------------------------ leaderboard

export function Leaderboard() {
  const t = useT();
  const { address } = useWallet();
  const [tab, setTab] = useState<"creators" | "traders">("creators");
  const [days, setDays] = useState<"1" | "7" | "30">("7");
  const { data } = useApi<LB>(`/leaderboard?days=${days}`, 30000);
  const rows = (tab === "creators" ? data?.creators.map((c) => ({ address: c.address, value: c.earnedUsd, sub: plural(t, c.coins, "{n} coin", "{n} coins") })) : data?.traders.map((x) => ({ address: x.address, value: x.volumeUsd, sub: plural(t, x.trades, "{n} trade", "{n} trades") }))) ?? [];
  const max = rows[0]?.value || 1;
  return (
    <div className="a-page">
      <div className="a-pagehead">
        <div>
          <h1 className="a-h1">{t("Leaderboard")}</h1>
          <p className="a-sub">{t("Who earned the most as a creator and who traded the most. Ranks only: no prizes are promised.")}</p>
        </div>
        <div className="a-row">
          <Tabs value={tab} onChange={setTab} label={t("Board")} items={[{ value: "creators", label: t("Creators") }, { value: "traders", label: t("Traders") }]} />
          <Select value={days} onChange={setDays} align="right" options={[{ value: "1", label: t("24 hours") }, { value: "7", label: t("7 days") }, { value: "30", label: t("30 days") }]} />
        </div>
      </div>
      {!data ? <Sk h={420} r={20} /> : rows.length === 0 ? <Empty icon="trophy" title={t("Nobody on the board yet")} /> : (
        <>
          <div className="a-podium">
            {rows.slice(0, 3).map((r, i) => (
              <div key={r.address}>
                <span className="a-row" style={{ justifyContent: "space-between" }}><span className="a-pill" data-tone={i === 0 ? "lime" : undefined}>#{i + 1}</span><Jazz address={r.address} size={28} /></span>
                <b className="a-mono">{usd(r.value)}</b>
                <span className="a-row" style={{ justifyContent: "space-between", fontSize: 13 }}><span className="a-mono">{short(r.address, 8, 6)}</span><span className="a-mute">{r.sub}</span></span>
              </div>
            ))}
          </div>
          <div className="a-tablewrap">
            <table className="a-table" data-compact>
              <thead><tr><th>{tab === "creators" ? t("Creator") : t("Trader")}</th><th style={{ width: "34%" }} /><th>{tab === "creators" ? t("Creator tax earned") : t("Volume")}</th><th>{tab === "creators" ? t("Coins") : t("Trades")}</th></tr></thead>
              <tbody>
                {rows.map((r, i) => (
                  <tr key={r.address} style={address?.toLowerCase() === r.address.toLowerCase() ? { background: "#F5FBDD" } : undefined}>
                    <td className="a-txt"><span className="a-row"><span className="a-rank">{i + 1}</span><Jazz address={r.address} size={18} /><Addr a={r.address} head={8} tail={6} />{address?.toLowerCase() === r.address.toLowerCase() ? <span className="a-pill" data-tone="lime">{t("You")}</span> : null}</span></td>
                    <td><Progress value={r.value / max} /></td>
                    <td>{usd(r.value)}</td>
                    <td className="a-mute">{r.sub}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  );
}

// ------------------------------------------------------------------ boost

export function BoostPage() {
  const t = useT();
  const { data: coins } = useApi<Coin[]>("/coins?sort=trending&limit=60", 30000);
  const [pick, setPick] = useState<string>("");
  const [q, setQ] = useState("");
  const coin = coins?.find((c) => c.address === pick) ?? null;
  const list = (coins ?? []).filter((c) => !q.trim() || `${c.name} ${c.symbol} ${c.address}`.toLowerCase().includes(q.trim().toLowerCase())).slice(0, 8);
  return (
    <div className="a-page">
      <div className="a-pagehead">
        <div>
          <h1 className="a-h1">{t("Boost")}</h1>
          <p className="a-sub">{t("Three spotlight slots at the top of the Board. Anyone can boost any CAISSON coin; payment goes on chain to the CAISSON treasury.")}</p>
        </div>
      </div>
      <Spotlight manage />
      <div className="a-cols">
        <div className="a-panel">
          <div className="a-panel-head"><h2 className="a-h3">{t("Pick a coin")}</h2></div>
          <div className="a-panel-body" style={{ display: "grid", gap: 10 }}>
            <span className="a-inwrap"><span className="a-pre"><Ic n="search" /></span><input className="a-input" value={q} placeholder={t("Name, ticker or address")} aria-label={t("Search")} onChange={(e) => setQ(e.target.value)} /></span>
            <div style={{ display: "grid", gap: 2 }}>
              {!coins ? <Sk h={200} /> : list.map((c) => (
                <button key={c.address} type="button" className="a-menu-item" style={{ height: 52 }} aria-selected={c.address === pick} onClick={() => setPick(c.address)}>
                  <Avatar src={c.image} size={34} />
                  <span className="a-grow"><b style={{ fontWeight: 620 }}>{c.name}</b> <span className="a-mono a-mute">${c.symbol}</span> <OfficialBadge c={c} /></span>
                  <span className="a-mono">{usd(c.mcapUsd)}</span>
                  {c.address === pick ? <Ic n="check" /> : null}
                </button>
              ))}
            </div>
          </div>
        </div>
        <div className="a-panel">
          <div className="a-panel-head"><h2 className="a-h3">{t("Choose how long")}</h2></div>
          <div className="a-panel-body">
            {coin ? <BoostBuy coin={coin} /> : <Empty icon="bolt" title={t("Pick a coin first")}>{t("Then choose 1, 6 or 24 hours.")}</Empty>}
          </div>
        </div>
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ terms

export function TermsPage() {
  const t = useT();
  const now = useNow(1);
  const { data } = useApi<Terms>("/terms", 15000);
  const { data: stats } = useApi<Stats>("/stats", 30000);
  if (!data) return <div className="a-page"><Sk h={200} r={20} /><Sk h={320} r={20} /></div>;
  const share = data.platformShareBps / 100;
  const contracts: [string, string][] = [[t("Launcher"), data.contracts.launcher], [t("Trade hook"), data.contracts.hook], [t("Boost"), data.contracts.boost], ["Uniswap v4 PoolManager", data.contracts.poolManager], ["Uniswap Universal Router", XL.universalRouter]];
  return (
    <div className="a-page">
      <div className="a-pagehead">
        <div>
          <h1 className="a-h1">{t("Terms, read from the chain")}</h1>
          <p className="a-sub">{t("What CAISSON takes, what is fixed forever, and every change ever made. The launch terms below are read from the contracts.")}</p>
        </div>
        {data.paused ? <span className="a-pill" data-tone="warn">{t("New launches are paused")}</span> : <span className="a-pill" data-tone="up"><i className="a-dot" />{t("Launches are open")}</span>}
      </div>

      <div className="a-hero" data-terms>
        <Aura />
        <div className="a-hero-copy" style={{ gap: 10 }}>
          <span className="a-eyebrow">{t("CAISSON's share of the trade tax, for coins launched now")}</span>
          <h1 className="a-mono" style={{ fontStretch: "100%", fontSize: "clamp(56px,8vw,120px)", letterSpacing: "-.06em" }}>{share.toFixed(share % 1 ? 1 : 0)}%</h1>
          <p>{share === 0 ? t("Creators and holders keep the whole tax.") : t("The rest goes to the creator and, on dividend coins, to holders.")}</p>
        </div>
        <div className="a-stage" style={{ gridTemplateRows: "auto", alignContent: "center", gap: 14 }}>
          <div className="a-split" style={{ height: 14 }}><i data-k="holders" style={{ flexGrow: 100 - share }} /><i data-k="platform" style={{ flexGrow: share }} /></div>
          <div className="a-row" style={{ justifyContent: "space-between", fontSize: 13.5 }}><span>{t("Creators and holders")} <b className="a-mono">{(100 - share).toFixed(share % 1 ? 1 : 0)}%</b></span><span>CAISSON <b className="a-mono">{share.toFixed(share % 1 ? 1 : 0)}%</b></span></div>
          {data.scheduled ? (
            <div className="a-row" style={{ padding: 12, borderRadius: 14, background: "var(--a-lime)", color: "var(--a-ink)", gap: 10 }}>
              <Ic n="clock" />
              <span className="a-grow">{t("Scheduled: {p} for coins launched after {d}", { p: bps(data.scheduled.bps), d: dateTime(data.scheduled.effectiveAt) })}</span>
              <b className="a-mono">{now ? clock(Number(data.scheduled.effectiveAt) - now) : ""}</b>
            </div>
          ) : <span className="a-hint">{t("No change is scheduled.")}</span>}
          <span className="a-hint">{t("Trades of tokens that were not launched on CAISSON cost 0.5%, paid in OKB or USDC inside the trade.")}</span>
        </div>
      </div>

      <div className="a-cols" style={{ "--n": 3 } as CSSProperties}>
        {[
          ["lock", t("Your coin's share never changes"), t("The share is read when a coin launches and locked into it. A later change only applies to coins launched after it.")],
          ["shield", t("Never above {p}", { p: bps(data.limits.maxPlatformBps) }), t("The cap is written in the launcher contract. The admin cannot pass it.")],
          ["clock", t("{h} hours' notice", { h: data.limits.increaseDelaySeconds / 3600 }), t("An increase takes effect {h} hours after it is sent on chain. A decrease applies at once.", { h: data.limits.increaseDelaySeconds / 3600 })],
        ].map(([icon, title, body]) => (
          <div key={title} className="a-soft" style={{ padding: 18, display: "grid", gap: 8 }}>
            <span className="a-avatar" style={{ "--s": "38px", background: "#fff" } as CSSProperties}><Ic n={icon!} /></span>
            <b style={{ fontWeight: 650 }}>{title}</b>
            <span className="a-sub" style={{ fontSize: 13.5 }}>{body}</span>
          </div>
        ))}
      </div>

      <div className="a-cols">
        <div className="a-panel">
          <div className="a-panel-head"><h2 className="a-h3">{t("Launch settings")}</h2></div>
          <div className="a-panel-body">
            {data.quotes.filter((q) => q.enabled).map((q) => {
              const dec = quoteDecimals(q.quote);
              const k = q.usd ?? (q.symbol === "USDC" ? 1 : (stats?.okbUsd ?? 0));
              return (
                <div key={q.quote} className="a-addr" style={{ alignItems: "flex-start" }}>
                  <span className="a-row"><QuoteLogo symbol={q.symbol} /><b style={{ color: "var(--a-ink)" }}>{q.symbol}</b></span>
                  <div className="a-mono" style={{ textAlign: "right", fontSize: 13 }}>
                    <div>{t("Opens at")} {fmtAmount(units(q.mcapLow, dec), q.symbol)} / {fmtAmount(units(q.mcapHigh, dec), q.symbol)}{k ? ` · ${usd(units(q.mcapLow, dec) * k)} / ${usd(units(q.mcapHigh, dec) * k)}` : ""}</div>
                    <div className="a-mute">{t("First buy up to")} {fmtAmount(units(q.firstBuyLow, dec), q.symbol)} / {fmtAmount(units(q.firstBuyHigh, dec), q.symbol)}</div>
                  </div>
                </div>
              );
            })}
            <div className="a-addr"><span>{t("Trade tax a creator can choose")}</span><b className="a-mono">{data.limits.taxBps.map((x) => `${x / 100}%`).join(" · ")}</b></div>
            <div className="a-addr"><span>{t("Anti-sniper rule (creator's switch)")}</span><b className="a-mono">{t("{p}% of supply per transaction, first {s} s", { p: data.limits.snipeMaxShare, s: data.limits.snipeWindowSeconds })}</b></div>
            <div className="a-addr"><span>{t("Launch fee")}</span><b className="a-mono">{t("None, gas only")}</b></div>
          </div>
        </div>
        <div className="a-panel">
          <div className="a-panel-head"><h2 className="a-h3">{t("Contracts")}</h2></div>
          <div className="a-panel-body">
            {contracts.map(([label, a]) => <div key={label} className="a-addr"><span>{label}</span><Copy text={a}><Addr a={a} head={8} tail={6} /></Copy></div>)}
            {data.treasury ? <div className="a-addr"><span>{t("Treasury")}</span><Addr a={data.treasury} head={8} tail={6} /></div> : null}
          </div>
        </div>
      </div>

      <div className="a-panel">
        <div className="a-panel-head"><h2 className="a-h3">{t("History of changes")}</h2><span className="a-mute" style={{ fontSize: 12.5 }}>{t("{n} on chain", { n: data.history.length })}</span></div>
        <div className="a-panel-body">
          {data.history.length === 0 ? <Empty icon="doc" title={t("No change has ever been made")}>{t("The share has been {p} since launch.", { p: bps(data.platformShareBps) })}</Empty> : (
            <div className="a-timeline">
              {data.history.map((h) => (
                <div key={h.id} className="a-tl">
                  <span className="a-pill" data-tone={h.kind === "CHANGED" ? "ink" : h.kind === "SCHEDULED" ? "lime" : undefined}>{h.kind === "CHANGED" ? t("In effect") : h.kind === "SCHEDULED" ? t("Scheduled") : t("Cancelled")}</span>
                  <span>{h.kind === "SCHEDULED" && h.effectiveAt ? t("{p} from {d}", { p: bps(h.bps), d: dateTime(h.effectiveAt) }) : bps(h.bps)}</span>
                  <span className="a-row a-mute" style={{ fontSize: 12.5 }}>{dateTime(h.timestamp)}<Addr a={h.txHash} tx /></span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ analytics

function Bars({ values, format, labels }: { values: number[]; format: (n: number) => string; labels: string[] }) {
  const max = Math.max(...values, 1e-9);
  const [hover, setHover] = useState<number | null>(null);
  const i = hover ?? values.length - 1;
  return (
    <div style={{ display: "grid", gap: 10 }}>
      <div className="a-row" style={{ justifyContent: "space-between", alignItems: "baseline" }}>
        <b className="a-mono" style={{ fontSize: 26, letterSpacing: "-.05em" }}>{format(values[i] ?? 0)}</b>
        <span className="a-mute a-mono" style={{ fontSize: 12 }}>{labels[i]}</span>
      </div>
      <div className="a-bars" onPointerLeave={() => setHover(null)}>
        {values.map((v, k) => (
          <i key={k} data-zero={v === 0 || undefined} style={{ height: `${Math.max(1.5, (v / max) * 100)}%`, "--i": k, opacity: hover === null || hover === k ? 1 : 0.35 } as CSSProperties} onPointerEnter={() => setHover(k)} />
        ))}
      </div>
    </div>
  );
}

export function Analytics() {
  const t = useT();
  const { data: s } = useApi<Stats>("/stats", 15000);
  const labels = useMemo(() => (s?.series ?? []).map((p) => new Date(p.t * 1000).toLocaleDateString("en-GB", { day: "2-digit", month: "short" })), [s]);
  if (!s) return <div className="a-page"><Sk h={90} r={20} /><Sk h={300} r={20} /></div>;
  const tax = Math.max(s.taxUsd, 1e-9);
  const parts = [
    { k: "creator", label: t("Creators"), v: s.creatorEarnedUsd, color: "var(--a-ink)" },
    { k: "holders", label: t("Holders"), v: s.holdersEarnedUsd, color: "var(--a-lime)" },
    { k: "burn", label: t("Buyback and burn"), v: s.burnEarnedUsd, color: "var(--a-orange)" },
    { k: "platform", label: "CAISSON", v: s.platformEarnedUsd, color: "#B9ADA3" },
  ];
  return (
    <div className="a-page">
      <div className="a-pagehead">
        <div>
          <h1 className="a-h1">{t("Analytics")}</h1>
          <p className="a-sub">{t("Everything that happened on CAISSON, added up from X Layer.")}</p>
        </div>
        <span className="a-pill a-mono"><QuoteLogo symbol="OKB" />OKB {usd(s.okbUsd)}</span>
      </div>
      <dl className="a-statline">
        <div><dt>{t("All-time volume")}</dt><dd><CountUp value={s.volumeUsd} format={usd} /></dd><small>{plural(t, s.trades, "{n} trade", "{n} trades")}</small></div>
        <div><dt>{t("24h volume")}</dt><dd><CountUp value={s.volume24hUsd} format={usd} /></dd><small>{plural(t, s.trades24h, "{n} trade", "{n} trades")}</small></div>
        <div><dt>{t("Coins launched")}</dt><dd><CountUp value={s.coins} format={(n) => String(Math.round(n))} /></dd><small>{t("{n} pay dividends", { n: s.dividendCoins })}</small></div>
        <div><dt>{t("Trade tax collected")}</dt><dd><CountUp value={s.taxUsd} format={usd} /></dd><small>{t("paid out as below")}</small></div>
        <div><dt>{t("Boost revenue")}</dt><dd><CountUp value={s.boostRevenueUsd} format={usd} /></dd><small>{quoteAmount(s.boostRevenue, "0x0000000000000000000000000000000000000000")}</small></div>
      </dl>
      <div className="a-cols">
        <div className="a-panel"><div className="a-panel-head"><h2 className="a-h3">{t("Volume per day, 30 days")}</h2></div><div className="a-panel-body"><Bars values={s.series.map((p) => p.volumeUsd)} labels={labels} format={usd} /></div></div>
        <div className="a-panel"><div className="a-panel-head"><h2 className="a-h3">{t("Launches per day, 30 days")}</h2></div><div className="a-panel-body"><Bars values={s.series.map((p) => p.launches)} labels={labels} format={(n) => `${n} ${t("coins")}`} /></div></div>
      </div>
      <div className="a-cols">
        <div className="a-panel">
          <div className="a-panel-head"><h2 className="a-h3">{t("Where the trade tax went")}</h2></div>
          <div className="a-panel-body" style={{ display: "grid", gap: 14 }}>
            <div className="a-split" style={{ height: 14 }}>{parts.map((p) => <i key={p.k} data-k={p.k} style={{ flexGrow: p.v }} />)}</div>
            <div className="a-legend">{parts.map((p) => <div key={p.k}><i style={{ background: p.color }} /><span>{p.label}</span><b>{usd(p.v)}</b><span className="a-mono a-mute" style={{ flex: "none", width: 52, textAlign: "right" }}>{((p.v / tax) * 100).toFixed(1)}%</span></div>)}</div>
          </div>
        </div>
        <div className="a-panel">
          <div className="a-panel-head"><h2 className="a-h3">{t("By pair")}</h2></div>
          <div className="a-panel-body">
            {s.perQuote.map((q) => {
              const symbol = quoteSymbol(q.id);
              return (
                <div key={q.id} className="a-addr">
                  <span className="a-row"><QuoteLogo symbol={symbol} /><b style={{ color: "var(--a-ink)" }}>{symbol}</b><span className="a-mute">{plural(t, q.coins, "{n} coin", "{n} coins")}</span></span>
                  <div className="a-mono" style={{ textAlign: "right", fontSize: 13 }}><div>{quoteAmount(q.volume, q.id)}</div><div className="a-mute">{compact(q.trades)} {t("trades")}</div></div>
                </div>
              );
            })}
            <div className="a-addr"><span>{t("Holder positions")}</span><b className="a-mono">{compact(s.holderPositions)}</b></div>
          </div>
        </div>
      </div>
      <div><Btn kind="line" href="/app/terms" arrow>{t("See the terms and their history")}</Btn></div>
    </div>
  );
}
