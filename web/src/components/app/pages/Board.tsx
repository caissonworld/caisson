"use client";
import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { useApi, useNow } from "@/lib/app/api";
import { compact, short, usd } from "@/lib/app/format";
import { plural, useT } from "@/lib/app/i18n";
import type { Boosts, Coin, Leaderboard, Stats, TapeTrade } from "@/lib/app/types";
import { CoinCard, CoinCardSk, CoinTable, FeedRow, coinHref } from "../coin";
import { Ic } from "../icons";
import { Spotlight } from "../Spotlight";
import { Aura } from "../Aura";
import { CoinName, OfficialCoin, useLookalike } from "../Official";
import { Avatar, Btn, Change, CountUp, Empty, Jazz, Select, Sk, Spark, Tabs } from "../ui";

type Tab = "trending" | "new" | "top" | "dividend";
const PATH: Record<Tab, string> = {
  trending: "/coins?sort=trending&limit=24",
  new: "/coins?sort=new&limit=24",
  top: "/coins?sort=mcap&limit=24",
  dividend: "/coins?filter=dividend&sort=trending&limit=24",
};

/** Ids seen so far; anything that shows up later is "fresh" and gets an entrance. */
function useFresh(ids: string[] | undefined) {
  const seen = useRef<Set<string> | null>(null);
  const fresh = useMemo(() => {
    if (!ids) return new Set<string>();
    if (!seen.current) {
      seen.current = new Set(ids);
      return new Set<string>();
    }
    const out = new Set(ids.filter((i) => !seen.current!.has(i)));
    ids.forEach((i) => seen.current!.add(i));
    return out;
  }, [ids]);
  return fresh;
}

/** The banner's right side: boosted (or top) coins, one at a time, with a live chart. */
function Stage({ coins, ready }: { coins: Coin[]; ready: boolean }) {
  const t = useT();
  const now = useNow(5);
  const [i, setI] = useState(0);
  const [hold, setHold] = useState(false);
  const n = coins.length;
  useEffect(() => {
    if (n < 2 || hold) return;
    const id = setTimeout(() => setI((x) => (x + 1) % n), 7000);
    return () => clearTimeout(id);
  }, [i, n, hold]);
  const c = coins[i % Math.max(1, n)];
  if (!c && ready) {
    // no coin on CAISSON yet: show what a launch gives instead of an endless loading card
    return (
      <div className="a-stage a-stage-first">
        <div className="a-stage-top"><span className="a-avatar" style={{ background: "var(--a-soft)" }}><Ic n="rocket" /></span><div className="a-grow"><b>{t("Be the first coin on CAISSON")}</b></div></div>
        <dl>
          <div><dt>{t("Launch fee")}</dt><dd>{t("None, gas only")}</dd></div>
          <div><dt>{t("Liquidity")}</dt><dd>{t("Locked forever")}</dd></div>
          <div><dt>{t("Supply")}</dt><dd className="a-mono">1,000,000,000</dd></div>
          <div><dt>{t("Pair")}</dt><dd>OKB / USDC</dd></div>
        </dl>
      </div>
    );
  }
  if (!c) {
    return (
      <div className="a-stage">
        <div className="a-stage-top"><Sk w={52} h={52} r={14} /><Sk w={140} h={20} /></div>
        <Sk h="100%" />
        <Sk w={120} h={14} />
      </div>
    );
  }
  const up = c.change24h >= 0;
  return (
    <div className="a-stage" onPointerEnter={() => setHold(true)} onPointerLeave={() => setHold(false)}>
      <div className="a-stage-view" key={c.address}>
        <div className="a-stage-top">
          <Avatar src={c.image} />
          <div className="a-grow">
            <CoinName c={c} />
            <small>${c.symbol} · {c.quoteSymbol}</small>
          </div>
          <div className="a-stage-num">
            <b>{usd(c.mcapUsd)}</b>
            <div className={`a-chg ${up ? "a-up" : "a-down"}`}><Ic n={up ? "up" : "down"} />{Math.abs(c.change24h).toFixed(1)}%</div>
          </div>
        </div>
        <Spark data={c.spark} draw fill color={up ? "var(--a-up)" : "var(--a-down)"} height="100%" />
      </div>
      <div className="a-stage-foot">
        {n > 1 ? (
          <div className="a-stage-dots">
            {coins.map((x, k) => (
              <button key={x.address} type="button" aria-label={x.name} aria-current={k === i % n} onClick={() => setI(k)} />
            ))}
          </div>
        ) : null}
        {c.boostedUntil && Number(c.boostedUntil) > now ? <span className="a-pill" data-tone="lime"><Ic n="bolt" />{t("Boosted")}</span> : <span className="a-pill">{t("Trending")}</span>}
        <span className="a-pill a-mono">{compact(c.holders)} {t("holders")}</span>
        <span className="a-pill a-mono">{t("24h volume")} {usd(c.volume24hUsd)}</span>
        {c.dividend ? <span className="a-pill"><Ic n="gift" />{t("Dividend")}</span> : null}
        <Link href={coinHref(c.address)} className="a-open">{t("Open")}<Ic n="arrow" /></Link>
      </div>
    </div>
  );
}

export function Board() {
  const t = useT();
  const now = useNow(1);
  const [tab, setTab] = useState<Tab>("trending");
  const [quote, setQuote] = useState<"all" | "okb" | "usdc" | "stock" | "meme">("all");
  const [view, setView] = useState<"grid" | "rows">("grid");
  const { data: coins } = useApi<Coin[]>(`${PATH[tab]}${quote === "all" ? "" : `&quote=${quote}`}`, 8000);
  const { data: trending } = useApi<Coin[]>(PATH.trending, 8000);
  const { data: stats } = useApi<Stats>("/stats", 15000);
  const { data: boosts } = useApi<Boosts>("/boosts", 10000);
  const { data: tape } = useApi<TapeTrade[]>("/trades?limit=24", 8000);
  const { data: lb } = useApi<Leaderboard>("/leaderboard?days=7", 60000);

  // The banner leaves out unpaid coins that only carry our name. A paid boost keeps its place.
  const lookalike = useLookalike();
  const spotlight = useMemo(() => {
    const out: Coin[] = [];
    for (const b of boosts?.active ?? []) if (b.coinInfo && !out.some((c) => c.address === b.coinInfo!.address)) out.push(b.coinInfo);
    for (const c of trending ?? []) if (out.length < 3 && !lookalike(c) && !out.some((x) => x.address === c.address)) out.push(c);
    return out.slice(0, 4);
  }, [boosts, trending, lookalike]);
  const freshCoins = useFresh(coins?.map((c) => c.address));
  const feed = (tape ?? []).filter((x) => !x.firstBuy).slice(0, 9);
  const freshTrades = useFresh(tape?.map((x) => x.id));

  return (
    <div className="a-page">
      <OfficialCoin />
      <section className="a-hero">
        <Aura />
        <div className="a-hero-copy">
          <span className="a-eyebrow"><i className="a-dot" data-live />{t("Live on X Layer")}</span>
          <div style={{ display: "grid", gap: 14 }}>
            <h1>{t("Launch a coin. Get paid on every trade.")}</h1>
            <p>{t("One confirmation puts your coin on Uniswap v4 with liquidity locked. You earn from every trade, in the asset your coin is priced in.")}</p>
          </div>
          <div className="a-hero-cta">
            <Btn kind="primary" size="l" href="/app/launch" arrow>{t("Launch a coin")}</Btn>
            <Btn kind="line" size="l" href="/app/docs">{t("How it works")}</Btn>
          </div>
        </div>
        <Stage coins={spotlight} ready={!!trending} />
      </section>

      <dl className="a-statline">
        <div><dt>{t("Coins launched")}</dt><dd>{stats ? <CountUp value={stats.coins} format={(n) => Math.round(n).toLocaleString("en-US")} /> : <Sk w={80} h={28} />}</dd><small>{stats ? t("{n} pay dividends", { n: stats.dividendCoins }) : " "}</small></div>
        <div><dt>{t("24h volume")}</dt><dd>{stats ? <CountUp value={stats.volume24hUsd} format={(n) => usd(n)} /> : <Sk w={110} h={28} />}</dd><small>{stats ? plural(t, stats.trades24h, "{n} trade", "{n} trades") : " "}</small></div>
        <div><dt>{t("Paid to creators")}</dt><dd>{stats ? <CountUp value={stats.creatorEarnedUsd} format={(n) => usd(n)} /> : <Sk w={110} h={28} />}</dd><small>{t("in the assets their coins are priced in")}</small></div>
        <div><dt>{t("Paid to holders")}</dt><dd>{stats ? <CountUp value={stats.holdersEarnedUsd} format={(n) => usd(n)} /> : <Sk w={110} h={28} />}</dd><small>{t("dividend coins")}</small></div>
        <div><dt>{t("All-time volume")}</dt><dd>{stats ? <CountUp value={stats.volumeUsd} format={(n) => usd(n)} /> : <Sk w={110} h={28} />}</dd><small>{stats ? t("{n} holder positions", { n: stats.holderPositions.toLocaleString("en-US") }) : " "}</small></div>
      </dl>

      <Spotlight />

      <div className="a-boardgrid">
        <section style={{ display: "grid", gap: 14, minWidth: 0 }}>
          <div className="a-toolbar">
            <Tabs<Tab>
              label={t("Coins")}
              value={tab}
              onChange={setTab}
              items={[
                { value: "trending", label: <><Ic n="flame" />{t("Trending")}</> },
                { value: "new", label: t("New") },
                { value: "top", label: t("Top") },
                { value: "dividend", label: t("Dividend") },
              ]}
            />
            <div className="a-right">
              <Select value={quote} onChange={setQuote} prefix={t("Pair")} align="right" options={[{ value: "all", label: t("All") }, { value: "okb", label: "OKB" }, { value: "usdc", label: "USDC" }, { value: "stock", label: t("Stocks") }, { value: "meme", label: t("Meme coins") }]} />
              <div className="a-viewtog" role="group" aria-label={t("View")}>
                <button type="button" aria-pressed={view === "grid"} aria-label={t("Cards")} onClick={() => setView("grid")}><Ic n="grid" /></button>
                <button type="button" aria-pressed={view === "rows"} aria-label={t("Table")} onClick={() => setView("rows")}><Ic n="rows" /></button>
              </div>
            </div>
          </div>
          {!coins ? (
            <div className="a-cards">{Array.from({ length: 8 }, (_, k) => <CoinCardSk key={k} />)}</div>
          ) : coins.length === 0 ? (
            <Empty title={t("No coins here yet")}><Btn kind="primary" href="/app/launch">{t("Launch the first one")}</Btn></Empty>
          ) : view === "grid" ? (
            <div className="a-cards">{coins.map((c) => <CoinCard key={c.address} c={c} fresh={freshCoins.has(c.address)} />)}</div>
          ) : (
            <CoinTable coins={coins} />
          )}
          <div style={{ display: "flex", justifyContent: "center", paddingTop: 4 }}>
            <Btn kind="line" href="/app/explore" arrow>{t("Explore every coin")}</Btn>
          </div>
        </section>

        <aside className="a-rail">
          <div className="a-panel">
            <div className="a-panel-head"><h2 className="a-h3">{t("Live trades")}</h2><i className="a-dot" data-live /></div>
            <div className="a-panel-body">
              <div className="a-feed">
                {tape ? feed.map((x) => <FeedRow key={x.id} tr={x} now={now} fresh={freshTrades.has(x.id)} />) : Array.from({ length: 6 }, (_, k) => <div key={k} className="a-feedrow"><Sk w={32} h={32} r={9} /><Sk h={14} /><Sk w={64} h={14} /></div>)}
                {tape && feed.length === 0 ? <Empty icon="candles" title={t("No trades yet")} /> : null}
              </div>
            </div>
          </div>
          <div className="a-panel">
            <div className="a-panel-head"><h2 className="a-h3">{t("Top creators, 7 days")}</h2><Link href="/app/leaderboard" className="a-mute" style={{ fontSize: 12.5 }}>{t("All")}</Link></div>
            <div className="a-panel-body">
              <div className="a-feed">
                {(lb?.creators ?? []).slice(0, 5).map((c, k) => (
                  <div key={c.address} className="a-feedrow">
                    <span className="a-rank">{k + 1}</span>
                    <span className="a-row"><Jazz address={c.address} /><span className="a-mono">{short(c.address, 6, 4)}</span></span>
                    <div className="a-amt"><div>{usd(c.earnedUsd)}</div><small>{plural(t, c.coins, "{n} coin", "{n} coins")}</small></div>
                  </div>
                ))}
                {!lb ? <Sk h={120} /> : null}
                {lb && !lb.creators.length ? <Empty icon="trophy" title={t("Nobody on the board yet")} /> : null}
              </div>
            </div>
          </div>
        </aside>
      </div>
    </div>
  );
}
