"use client";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import type { Hex } from "viem";
import { useApi } from "@/lib/app/api";
import { compact, price, usd } from "@/lib/app/format";
import { useT } from "@/lib/app/i18n";
import type { MarketPool } from "@/lib/app/market";
import type { MarketBar, MarketRow, MarketTrade } from "@/lib/app/types";
import { Chart, type Bar } from "../Chart";
import { coinHref } from "../coin";
import { Ic } from "../icons";
import { OfficialBadge, StandingNotice } from "../Official";
import { MarketTicket, logoOf } from "../MarketTicket";
import { Addr, Avatar, Btn, Copy, Empty, Flash, Jazz, Modal, Sk, Tabs, Tip } from "../ui";
import { ScanTab, TFS } from "./CoinPage";
import { pctOrDash, since, useWall } from "./Markets";

type Detail = { token: MarketRow | null; caisson: boolean; pools: MarketPool[]; okbUsd: number };
const dexName = (dex: string) => dex.replace(/-x-layer$/, "").split("-").map((w) => (/^v\d$/.test(w) ? w : w.charAt(0).toUpperCase() + w.slice(1))).join(" ");

function Trades({ address, symbol, now }: { address: Hex; symbol: string; now: number }) {
  const t = useT();
  const { data } = useApi<MarketTrade[]>(`/market/trades/${address}`, 3000);
  const seen = useRef<Set<string> | null>(null);
  const fresh = useMemo(() => {
    if (!data) return new Set<string>();
    const old = seen.current;
    const out = new Set(old ? data.filter((x) => !old.has(x.id)).map((x) => x.id) : []);
    seen.current = new Set(data.map((x) => x.id));
    return out;
  }, [data]);
  if (!data) return <Sk h={240} r={16} />;
  if (data.length === 0) return <Empty icon="candles" title={t("No recent trades")}>{t("Nobody traded this token in the last hour.")}</Empty>;
  return (
    <div className="a-tablewrap">
      <table className="a-table a-tradelog" data-compact>
        <thead><tr><th>{t("Time")}</th><th>{t("Type")}</th><th>{t("Value")}</th><th className="a-trunc" style={{ maxWidth: 120 }}>{symbol}</th><th>{t("Price")}</th><th>{t("Trader")}</th><th>{t("Tx")}</th></tr></thead>
        <tbody>
          {data.map((x) => (
            <tr key={x.id} data-new={fresh.has(x.id) ? (x.buy ? "buy" : "sell") : undefined}>
              <td className="a-mute">{now ? since(x.at, now) : ""}</td>
              <td className="a-txt"><b className={x.buy ? "a-up" : "a-down"}>{x.buy ? t("Buy") : t("Sell")}</b></td>
              <td>{usd(x.usd)}</td>
              <td>{x.amount >= 1 ? compact(x.amount) : x.amount.toPrecision(3)}</td>
              <td>{price(x.priceUsd)}</td>
              <td>{x.trader ? <span className="a-row" style={{ justifyContent: "flex-end", gap: 6 }}><Jazz address={x.trader} size={14} /><Addr a={x.trader} head={6} tail={4} /></span> : "–"}</td>
              <td><a className="a-mute" href={`https://www.oklink.com/xlayer/tx/${x.tx}`} target="_blank" rel="noreferrer" aria-label={t("Open transaction")}><Ic n="ext" /></a></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Pools({ pools, main }: { pools: MarketPool[]; main: string }) {
  const t = useT();
  if (!pools.length) return <Empty icon="coins" title={t("No Uniswap pool to trade in")}>{t("This token has no Uniswap pool against OKB, USDC, USD₮0 or USDG that we could find.")}</Empty>;
  return (
    <div className="a-panel"><div className="a-panel-body" style={{ paddingTop: 8 }}>
      {pools.map((p) => (
        <div key={p.address} className="a-addr">
          <span className="a-row" style={{ gap: 8 }}><img className="a-qlogo" src="/assets/logos/uniswap.svg" alt="" />Uniswap v{p.v}{p.v === 3 || (p.v === 4 && p.fee < 1_000_000) ? <small className="a-mute">{(p.fee / 10_000).toFixed(2)}%</small> : null}{p.address === main ? <span className="a-pill" data-tone="lime">{t("Main pool")}</span> : null}</span>
          <b className="a-mono" style={{ fontWeight: 540 }}>{p.reserveUsd > 0 ? usd(p.reserveUsd) : "–"} <Copy text={p.address}><span className="a-mute">{p.address.slice(0, 6)}…{p.address.slice(-4)}</span></Copy></b>
        </div>
      ))}
    </div></div>
  );
}

/** /app/trade/<address>: any X Layer token. Coins launched on CAISSON have their own, richer page. */
export function TokenPage({ address }: { address: Hex }) {
  const t = useT();
  const router = useRouter();
  const now = useWall(1);
  const { data, error } = useApi<Detail>(`/market/token/${address}`, 5000);
  const [tf, setTf] = useState<(typeof TFS)[number]["v"]>("300");
  const [mcap, setMcap] = useState(false);
  const [log, setLog] = useState(false);
  const [tab, setTab] = useState<"trades" | "pools" | "scan">("trades");
  const [hover, setHover] = useState<Bar | null>(null);
  const [sheet, setSheet] = useState<"buy" | "sell" | null>(null);
  const { data: candles } = useApi<MarketBar[]>(data && !data.caisson ? `/market/candles/${address}?tf=${tf}` : null, 5000);
  useEffect(() => { if (data?.caisson) router.replace(coinHref(address)); }, [data?.caisson, address, router]);
  // the list of pools rarely changes: keep one identity so the ticket does not start over on every poll
  const poolKey = data?.pools.map((p) => p.address).join() ?? "";
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const pools = useMemo(() => data?.pools ?? [], [poolKey]);
  const r = data?.token;
  const supply = r && r.fdvUsd && r.priceUsd ? r.fdvUsd / r.priceUsd : 0;
  const k = mcap && supply ? supply : 1;
  const bars = useMemo(() => (candles ?? []).map((b) => ({ ...b, o: b.o * k, h: b.h * k, l: b.l * k, c: b.c * k })), [candles, k]);

  if (error && !data) return <div className="a-page"><Empty icon="compass" title={t("Token not found")}>{t("There is no token at this address on X Layer.")}<Btn kind="dark" href="/app/trade">{t("All markets")}</Btn></Empty></div>;
  if (!data || data.caisson || !r) {
    return (
      <div className="a-page">
        <div className="a-row" style={{ gap: 14 }}><Sk w={64} h={64} r={18} /><div style={{ display: "grid", gap: 8 }}><Sk w={220} h={26} /><Sk w={300} h={14} /></div></div>
        <div className="a-coin"><Sk h={520} r={20} /><Sk h={520} r={20} /></div>
      </div>
    );
  }
  const shown = hover ?? bars[bars.length - 1];
  const f = (n: number) => (mcap ? usd(n) : price(n));
  const total = r.buys24h + r.sells24h;
  const kind = r.kind === "major" ? t("Major") : r.kind === "stock" ? t("Stock") : null;

  return (
    <div className="a-page a-coinpage">
      <header className="a-coinhead">
        <Avatar src={logoOf(r)} alt={r.name} />
        <div style={{ minWidth: 0 }}>
          <div className="a-row" style={{ gap: 10, flexWrap: "wrap" }}>
            <h1>{r.name}</h1>
            {r.symbol !== r.name ? <span className="a-mono a-mute" style={{ fontSize: 15 }}>{r.symbol}</span> : null}
            {kind ? <span className="a-pill">{kind}</span> : null}
            <OfficialBadge c={r} />
            {r.listed ? <span className="a-pill" data-tone="up"><Ic n="check" />{t("Listed on CoinGecko")}</span> : null}
          </div>
          <div className="a-coinhead-meta">
            <Copy text={r.address} label={t("Copy token address")}>{r.address.slice(0, 8)}…{r.address.slice(-6)}</Copy>
            {r.dex ? <><span>·</span><span className="a-row" style={{ gap: 5 }}>{r.dex.startsWith("uniswap") ? <img className="a-qlogo" src="/assets/logos/uniswap.svg" alt="" /> : null}{dexName(r.dex)}{r.quote ? ` · ${r.quote}` : ""}</span></> : null}
            {r.createdAt && now ? <><span>·</span><span>{t("{x} old", { x: since(r.createdAt, now) })}</span></> : null}
            <a className="a-social" href={`https://www.oklink.com/xlayer/token/${r.address}`} target="_blank" rel="noreferrer" aria-label="OKLink"><Ic n="ext" /></a>
          </div>
        </div>
        <dl className="a-coinhead-nums">
          <div><dt>{t("Price")}</dt><dd><Flash value={r.priceUsd}>{price(r.priceUsd)}</Flash></dd></div>
          <div><dt>{t("24h")}</dt><dd>{pctOrDash(r.change24h)}</dd></div>
          <div><dt>{t("Market cap")}</dt><dd>{usd(r.mcapUsd ?? r.fdvUsd)}</dd></div>
          <div><dt>{t("24h volume")}</dt><dd>{usd(r.volume24hUsd)}</dd></div>
          <div><dt>{t("Liquidity")}</dt><dd>{usd(r.liquidityUsd)}</dd></div>
        </dl>
      </header>
      <StandingNotice c={r} />

      <div className="a-coin">
        <div className="a-stack">
          <div className="a-chartbox">
            <div className="a-chart-bar">
              <Tabs value={tf} onChange={setTf} label={t("Timeframe")} items={TFS.map((x) => ({ value: x.v, label: x.l }))} />
              {supply && r.kind === "meme" ? <Tabs value={mcap ? "m" : "p"} onChange={(v) => setMcap(v === "m")} label={t("Scale")} items={[{ value: "p", label: t("Price") }, { value: "m", label: t("Market cap") }]} /> : null}
              <button type="button" className="a-pill" data-tone={log ? "ink" : "line"} aria-pressed={log} onClick={() => setLog(!log)}>Log</button>
              {shown ? (
                <div className="a-ohlc">
                  <span>O <b>{f(shown.o)}</b></span><span>H <b>{f(shown.h)}</b></span><span>L <b>{f(shown.l)}</b></span>
                  <span>C <b className={shown.c >= shown.o ? "a-up" : "a-down"}>{f(shown.c)}</b></span><span>V <b>{usd(shown.v)}</b></span>
                </div>
              ) : null}
            </div>
            {!candles ? <div className="a-chart"><Sk h="100%" r={0} /></div> : bars.length ? <Chart key={tf} bars={bars} tf={Number(tf)} mcap={mcap} log={log} onHover={setHover} /> : <div className="a-chart" style={{ display: "grid", placeItems: "center" }}><Empty icon="chart" title={t("The chart is loading")}>{t("History arrives in a few seconds.")}</Empty></div>}
          </div>

          <Tabs
            kind="line"
            value={tab}
            onChange={setTab}
            label={t("Details")}
            items={[{ value: "trades", label: t("Trades") }, { value: "pools", label: t("Pools"), count: String(pools.length) }, { value: "scan", label: <><Ic n="shield" />{t("Scan")}</> }]}
          />
          {tab === "trades" ? <Trades address={address} symbol={r.symbol} now={now} /> : tab === "pools" ? <Pools pools={data.pools} main={r.pool} /> : <ScanTab address={r.address} />}
        </div>

        <aside className="a-coin-side">
          <MarketTicket r={r} pools={pools} okbUsd={data.okbUsd} />
          {total > 0 ? (
            <div className="a-panel"><div className="a-panel-body" style={{ display: "grid", gap: 10, paddingTop: 14 }}>
              <div className="a-row" style={{ justifyContent: "space-between", fontSize: 13 }}><span>{t("Buys and sells, 24h")}</span><b className="a-mono">{compact(total)}</b></div>
              <div className="a-split"><i style={{ flexGrow: r.buys24h, background: "var(--a-up)" }} /><i style={{ flexGrow: r.sells24h, background: "var(--a-down)" }} /></div>
              <div className="a-row" style={{ justifyContent: "space-between", fontSize: 12.5 }}><span className="a-up a-mono">{compact(r.buys24h)} {t("buys")}</span><span className="a-down a-mono">{compact(r.sells24h)} {t("sells")}</span></div>
            </div></div>
          ) : null}
          {r.kind === "major" ? null : <div className="a-panel"><div className="a-panel-body" style={{ paddingTop: 14, display: "grid", gap: 6 }}>
            <b style={{ fontWeight: 620 }}>{t("This token was not launched on CAISSON")}<Tip text={t("Coins launched here have locked liquidity, a fixed tax and no fee on top of it. This one follows its own contract.")} /></b>
            <p className="a-hint">{r.listed ? t("It is listed on CoinGecko under this exact address.") : t("Anyone can create a token with any name. Check the address, and open the Scan tab before you buy.")}</p>
          </div></div>}
        </aside>
      </div>

      <div className="a-mobilebar">
        <Btn kind="buy" size="l" block onClick={() => setSheet("buy")}>{t("Buy")}</Btn>
        <Btn kind="sell" size="l" block onClick={() => setSheet("sell")}>{t("Sell")}</Btn>
      </div>
      <Modal open={sheet !== null} onClose={() => setSheet(null)} title={r.name}>
        {sheet ? <div style={{ margin: "0 -16px -16px" }}><MarketTicket r={r} pools={pools} okbUsd={data.okbUsd} initialSide={sheet} /></div> : null}
      </Modal>
    </div>
  );
}
