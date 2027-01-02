"use client";
import Link from "next/link";
import { useEffect, useMemo, useState, type CSSProperties } from "react";
import type { Hex } from "viem";
import { useApi, useNow } from "@/lib/app/api";
import { affiliateAbi, erc20Abi, hookAbi } from "@/lib/app/chain";
import { ago, bps, clock, compact, dateTime, price, quoteAmount, quoteDecimals, quoteUsdOf, tokens, units, usd } from "@/lib/app/format";
import { useT } from "@/lib/app/i18n";
import type { Candle, CoinDetail, Holder, ScanResult, Stats, Trade } from "@/lib/app/types";
import { ShareEarn } from "../Affiliate";
import { BoostModal } from "../Boost";
import { Chart, toBars, type Bar } from "../Chart";
import { Chips, taxParts } from "../coin";
import { Ic } from "../icons";
import { OfficialTick, StandingNotice } from "../Official";
import { ScanChecks } from "../ScanView";
import { Ticket } from "../Ticket";
import { Addr, Avatar, Btn, Change, Copy, Empty, Flash, Jazz, Modal, Progress, QuoteLogo, Sk, Tabs, Tip } from "../ui";
import { useTx, useWallet, xlayer } from "../wallet";

export const TFS = [
  { v: "60", l: "1m" }, { v: "300", l: "5m" }, { v: "900", l: "15m" }, { v: "3600", l: "1h" }, { v: "14400", l: "4h" }, { v: "86400", l: "1D" },
] as const;

function TaxSplit({ c }: { c: CoinDetail["coin"] }) {
  const t = useT();
  const { creator, holders, burn, platform } = taxParts(c);
  const rows = [
    { k: "creator", label: t("Creator"), v: creator, color: "var(--a-ink)" },
    { k: "holders", label: t("Holders"), v: holders, color: "var(--a-lime)" },
    { k: "burn", label: t("Buyback and burn"), v: burn, color: "var(--a-orange)" },
    { k: "platform", label: "CAISSON", v: platform, color: "#B9ADA3" },
  ].filter((r) => r.v > 0 || r.k === "creator");
  return (
    <div className="a-panel">
      <div className="a-panel-head">
        <h2 className="a-h3">{t("Where the {p} tax goes", { p: bps(c.taxBps) })}</h2>
        <Tip text={t("Fixed when the coin launched. Nobody can change it, not even CAISSON.")} />
      </div>
      <div className="a-panel-body" style={{ display: "grid", gap: 12 }}>
        <div className="a-split">{rows.map((r) => <i key={r.k} data-k={r.k} style={{ flexGrow: r.v }} />)}</div>
        <div className="a-legend">
          {rows.map((r) => (
            <div key={r.k}><i style={{ background: r.color }} /><span>{r.label}</span><b>{r.v.toFixed(r.v % 1 ? 1 : 0)}%</b></div>
          ))}
        </div>
        {c.affiliateBps > 0 && creator > 0 ? <p className="a-hint">{t("The creator gives {p} of their part to whoever brought the trader.", { p: bps(c.affiliateBps) })}</p> : null}
      </div>
    </div>
  );
}

function Earnings({ detail, okbUsd }: { detail: CoinDetail; okbUsd: number }) {
  const t = useT();
  const { address, d, pub, openModal } = useWallet();
  const c = detail.coin;
  const tx = useTx();
  const k = quoteUsdOf(c, okbUsd);
  const dec = quoteDecimals(c.quote);
  const isCreator = !!address && address.toLowerCase() === c.creator.toLowerCase();
  // read straight from the coin for this wallet (the holders list only carries the 50 largest)
  const [owed, setOwed] = useState<bigint | null>(null);
  useEffect(() => {
    if (!c.dividend || !address) return setOwed(null);
    let on = true;
    const load = () =>
      pub.readContract({ abi: erc20Abi, address: c.address, functionName: "dividendOf", args: [address] }).then((v) => { if (on) setOwed(v); }).catch(() => {});
    void load();
    const id = setInterval(() => { if (!document.hidden) void load(); }, 8000);
    return () => { on = false; clearInterval(id); };
  }, [pub, address, c.address, c.dividend, tx.step === "ok"]); // eslint-disable-line react-hooks/exhaustive-deps
  const fees = detail.unclaimed.creatorFees ? BigInt(detail.unclaimed.creatorFees) : 0n;
  if (!c.dividend && !isCreator) return null;
  const claim = (fn: "claimDividends" | "claimCreatorFees", title: string) =>
    tx.run(title, async (cl) => {
      // while the coin shares with affiliates, that contract pays the creator their part
      if (fn === "claimCreatorFees" && c.affiliateBps > 0) {
        const call = { account: cl.account!, abi: affiliateAbi, address: d.affiliate!, functionName: "withdraw", args: [c.address] } as const;
        await pub.simulateContract(call);
        return cl.writeContract({ ...call, chain: xlayer });
      }
      await pub.simulateContract({ account: cl.account!, abi: hookAbi, address: d.hook, functionName: fn, args: [c.address] });
      return cl.writeContract({ account: cl.account!, chain: xlayer, abi: hookAbi, address: d.hook, functionName: fn, args: [c.address] });
    }, t("Paid to your wallet"));
  return (
    <div className="a-panel">
      <div className="a-panel-head"><h2 className="a-h3">{isCreator ? t("Your earnings") : t("Your dividends")}</h2><span className="a-pill" data-tone="lime"><QuoteLogo symbol={c.quoteSymbol} />{t("Paid in {q}", { q: c.quoteSymbol })}</span></div>
      <div className="a-panel-body" style={{ display: "grid", gap: 12 }}>
        {isCreator ? (
          <div className="a-row" style={{ justifyContent: "space-between" }}>
            <div className="a-kv"><dt>{t("Creator tax to claim")}</dt><dd style={{ fontSize: 18 }}>{quoteAmount(fees, c.quote)} <span className="a-mute">· {usd(units(fees, dec) * k)}</span></dd></div>
            <Btn kind="dark" size="s" step={tx.step} disabled={fees === 0n} onClick={() => void claim("claimCreatorFees", t("Claim creator tax"))}>{t("Claim")}</Btn>
          </div>
        ) : null}
        {c.dividend ? (
          <div className="a-row" style={{ justifyContent: "space-between" }}>
            <div className="a-kv">
              <dt>{t("Dividends to claim")}</dt>
              <dd style={{ fontSize: 18 }}>{address && owed !== null ? <>{quoteAmount(owed, c.quote)} <span className="a-mute">· {usd(units(owed, dec) * k)}</span></> : "–"}</dd>
            </div>
            {address ? (
              <Btn kind="lime" size="s" step={isCreator ? "idle" : tx.step} disabled={!owed} onClick={() => void claim("claimDividends", t("Claim dividends"))}>{t("Claim")}</Btn>
            ) : (
              <Btn kind="soft" size="s" onClick={openModal}>{t("Connect")}</Btn>
            )}
          </div>
        ) : null}
        {c.dividend ? <p className="a-hint">{t("Holders earn {p} of every trade's tax, split by how much they hold. {x} paid so far.", { p: `${((100 - c.platformBps / 100) * c.holderBps / 10000).toFixed(0)}%`, x: quoteAmount(c.holdersEarned, c.quote) })}</p> : null}
      </div>
    </div>
  );
}

function TradesTab({ c, okbUsd }: { c: CoinDetail["coin"]; okbUsd: number }) {
  const t = useT();
  const now = useNow(1);
  const { data } = useApi<Trade[]>(`/coins/${c.address}/trades?limit=60`, 5000);
  const k = quoteUsdOf(c, okbUsd);
  if (!data) return <Sk h={240} r={16} />;
  if (data.length === 0) return <Empty icon="candles" title={t("No trades yet")}>{t("Be the first to trade this coin.")}</Empty>;
  return (
    <div className="a-tablewrap">
      <table className="a-table" data-compact>
        <thead><tr><th>{t("Time")}</th><th>{t("Type")}</th><th>{t("Price")}</th><th>{c.quoteSymbol}</th><th>${c.symbol}</th><th>{t("Tax")}</th><th>{t("Trader")}</th><th>{t("Tx")}</th></tr></thead>
        <tbody>
          {data.map((x) => (
            <tr key={x.id}>
              <td className="a-mute" title={dateTime(x.timestamp)}>{now ? ago(x.timestamp, now) : ""}</td>
              <td className="a-txt"><b className={x.isBuy ? "a-up" : "a-down"}>{x.firstBuy ? t("First buy") : x.isBuy ? t("Buy") : t("Sell")}</b></td>
              <td>{price((Number(x.priceE18) / 1e18 / 10 ** quoteDecimals(c.quote)) * k)}</td>
              <td>{quoteAmount(x.quoteAmount, c.quote, false)}</td>
              <td>{tokens(x.tokenAmount)}</td>
              <td className="a-mute">{quoteAmount(x.tax, c.quote, false)}</td>
              <td><span className="a-row" style={{ justifyContent: "flex-end", gap: 6 }}><Jazz address={x.trader} size={14} /><Addr a={x.trader} head={6} tail={4} /></span></td>
              <td><a className="a-mute" href={`https://www.oklink.com/xlayer/tx/${x.txHash}`} target="_blank" rel="noreferrer" aria-label={t("Open transaction")}><Ic n="ext" /></a></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function HoldersTab({ c }: { c: CoinDetail["coin"] }) {
  const t = useT();
  const { data } = useApi<Holder[]>(`/coins/${c.address}/holders`, 15000);
  if (!data) return <Sk h={240} r={16} />;
  const tagLabel: Record<string, string> = { pool: t("Liquidity pool (locked)"), burned: t("Burned"), creator: t("Creator"), contract: t("Contract") };
  return (
    <div className="a-tablewrap">
      <table className="a-table" data-compact>
        <thead><tr><th>{t("Holder")}</th><th>{t("Share")}</th><th>${c.symbol}</th>{c.dividend ? <th>{t("Dividends to claim")}</th> : null}</tr></thead>
        <tbody>
          {data.map((h, i) => (
            <tr key={h.address}>
              <td className="a-txt">
                <span className="a-row"><span className="a-rank">{i + 1}</span><Jazz address={h.address} size={16} /><Addr a={h.address} />{h.tag ? <span className="a-pill" data-tone={h.tag === "creator" ? "orange" : undefined}>{h.tag === "pool" ? <Ic n="lock" /> : null}{tagLabel[h.tag]}</span> : null}</span>
              </td>
              <td><span className="a-row" style={{ justifyContent: "flex-end" }}><span style={{ width: 70 }}><Progress value={h.share / 100} /></span>{h.share.toFixed(2)}%</span></td>
              <td>{tokens(h.balance)}</td>
              {c.dividend ? <td>{h.dividendOwed && h.dividendOwed !== "0" ? quoteAmount(h.dividendOwed, c.quote) : "–"}</td> : null}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function ScanTab({ address }: { address: Hex }) {
  const t = useT();
  const { data, error } = useApi<ScanResult>(`/scan/${address}`);
  if (error) return <Empty icon="shield" title={t("Scan is not available right now")} />;
  if (!data) return <div style={{ display: "grid", gap: 12 }}><div className="a-scanning" /><Sk h={200} r={16} /></div>;
  return (
    <div className="a-panel"><div className="a-panel-body" style={{ paddingTop: 6 }}>
      <ScanChecks r={data} />
      <div style={{ paddingTop: 12 }}><Btn kind="line" size="s" href={`/app/scan?a=${address}`} arrow>{t("Open the full scan")}</Btn></div>
    </div></div>
  );
}

function AboutTab({ detail, okbUsd }: { detail: CoinDetail; okbUsd: number }) {
  const t = useT();
  const { d } = useWallet();
  const c = detail.coin;
  const k = quoteUsdOf(c, okbUsd);
  const dec = quoteDecimals(c.quote);
  const row = (label: string, value: React.ReactNode) => <div className="a-addr"><span>{label}</span><b className="a-mono" style={{ fontWeight: 540 }}>{value}</b></div>;
  return (
    <div className="a-cols">
      <div className="a-panel"><div className="a-panel-body" style={{ paddingTop: 12 }}>
        {c.description ? <p className="a-sub" style={{ paddingBottom: 12 }}>{c.description}</p> : null}
        {row(t("Coin address"), <Copy text={c.address}><Addr a={c.address} /></Copy>)}
        {row(t("Creator"), <Addr a={c.creator} />)}
        {row(t("Launched"), dateTime(c.createdAt))}
        {row(t("Supply"), "1,000,000,000")}
        {row(t("Pair"), <span className="a-row" style={{ gap: 6 }}><QuoteLogo symbol={c.quoteSymbol} />{c.quoteSymbol} · Uniswap v4</span>)}
        {row(t("Liquidity"), <span className="a-row" style={{ gap: 6 }}><Ic n="lock" />{t("Locked forever")}</span>)}
        {row(t("Hook"), <Addr a={d.hook} />)}
      </div></div>
      <div className="a-panel"><div className="a-panel-body" style={{ paddingTop: 12 }}>
        {row(t("Opening market cap"), usd(units(c.startMcap, dec) * k))}
        {row(t("All-time high"), usd((Number(c.athPriceE18) / 1e18 / 10 ** dec) * 1e9 * k))}
        {row(t("All-time volume"), usd(c.volumeUsd))}
        {row(t("Buys / sells"), `${c.buys} / ${c.sells}`)}
        {row(t("Tax paid so far"), quoteAmount(c.taxTotal, c.quote))}
        {row(t("Paid to creator"), quoteAmount(c.creatorEarned, c.quote))}
        {c.affiliateEarned !== "0" ? row(t("Paid to affiliates"), quoteAmount(c.affiliateEarned, c.quote)) : null}
        {c.dividend ? row(t("Paid to holders"), quoteAmount(c.holdersEarned, c.quote)) : null}
        {c.burnBps > 0 ? row(t("Bought back and burned"), `${tokens(c.tokensBurned)} ${c.symbol}`) : null}
        {row(t("Creator's first buy"), c.firstBuy === "0" ? t("None") : quoteAmount(c.firstBuy, c.quote))}
        {row(t("Anti-sniper rule at launch"), c.antiSnipe ? t("On") : t("Off"))}
      </div></div>
    </div>
  );
}

export function CoinPage({ address }: { address: Hex }) {
  const t = useT();
  const now = useNow(1);
  const w = useWallet();
  const { data: detail, error } = useApi<CoinDetail>(`/coins/${address}`, 5000);
  const { data: stats } = useApi<Stats>("/stats", 15000);
  const [tf, setTf] = useState<(typeof TFS)[number]["v"]>("300");
  const [mcap, setMcap] = useState(true);
  const [log, setLog] = useState(false);
  const [tab, setTab] = useState<"trades" | "holders" | "scan" | "about">("trades");
  const [hover, setHover] = useState<Bar | null>(null);
  const [sheet, setSheet] = useState<"buy" | "sell" | null>(null);
  const [boost, setBoost] = useState(false);
  const { data: candles } = useApi<Candle[]>(`/coins/${address}/candles?tf=${tf}&n=400`, 5000);
  const okbUsd = stats?.okbUsd ?? 0;
  const c = detail?.coin;
  const k = c ? quoteUsdOf(c, okbUsd) : 0;
  const unit = c ? k / 10 ** quoteDecimals(c.quote) : 0; // USD per raw quote unit
  const bars = useMemo(() => (candles && unit ? toBars(candles, unit, mcap, unit) : []), [candles, unit, mcap]);

  if (error && !detail) return <div className="a-page"><Empty icon="compass" title={t("Coin not found")}><Btn kind="dark" href="/app/explore">{t("Explore coins")}</Btn></Empty></div>;
  if (!c) {
    return (
      <div className="a-page">
        <div className="a-row" style={{ gap: 14 }}><Sk w={64} h={64} r={18} /><div style={{ display: "grid", gap: 8 }}><Sk w={220} h={26} /><Sk w={300} h={14} /></div></div>
        <div className="a-coin"><Sk h={520} r={20} /><Sk h={520} r={20} /></div>
      </div>
    );
  }
  const last = bars[bars.length - 1];
  const shown = hover ?? last;
  const boosted = c.boostedUntil && Number(c.boostedUntil) > now;
  const isCreator = !!w.address && w.address.toLowerCase() === c.creator.toLowerCase();
  const f = (n: number) => (mcap ? usd(n) : price(n));

  return (
    <div className="a-page a-coinpage">
      <header className="a-coinhead">
        <Avatar src={c.image} alt={c.name} />
        <div style={{ minWidth: 0 }}>
          <div className="a-row" style={{ gap: 10, flexWrap: "wrap" }}>
            <h1>{c.name}</h1>
            <OfficialTick c={c} />
            <span className="a-mono a-mute" style={{ fontSize: 15 }}>${c.symbol}</span>
            <Chips c={c} now={now} max={5} />
          </div>
          <div className="a-coinhead-meta">
            <Copy text={c.address} label={t("Copy coin address")}>{c.address.slice(0, 8)}…{c.address.slice(-6)}</Copy>
            <span>·</span>
            <span>{t("by")} <Addr a={c.creator} /></span>
            <span>·</span>
            <span>{now ? t("{x} old", { x: ago(c.createdAt, now) }) : ""}</span>
            {c.links.website ? <a className="a-social" href={c.links.website} target="_blank" rel="noreferrer nofollow" aria-label={t("Website")}><Ic n="globe" /></a> : null}
            {c.links.x ? <a className="a-social" href={c.links.x} target="_blank" rel="noreferrer nofollow" aria-label="X"><Ic n="xlogo" /></a> : null}
            {c.links.telegram ? <a className="a-social" href={c.links.telegram} target="_blank" rel="noreferrer nofollow" aria-label="Telegram"><Ic n="tg" /></a> : null}
            {isCreator ? <Link href={`/app/creators?edit=${c.address}`} className="a-pill" data-tone="line"><Ic n="edit" />{t("Edit profile")}</Link> : null}
          </div>
        </div>
        <dl className="a-coinhead-nums">
          <div><dt>{t("Market cap")}</dt><dd><Flash value={c.mcapUsd}>{usd(c.mcapUsd)}</Flash></dd></div>
          <div><dt>{t("Price")}</dt><dd>{price(c.priceUsd)}</dd></div>
          <div><dt>{t("24h")}</dt><dd><Change value={c.change24h} /></dd></div>
          <div><dt>{t("24h volume")}</dt><dd>{usd(c.volume24hUsd)}</dd></div>
          <div><dt>{t("Holders")}</dt><dd>{compact(c.holders)}</dd></div>
        </dl>
      </header>
      <StandingNotice c={c} />

      <div className="a-coin">
        <div className="a-stack">
          <div className="a-chartbox">
            <div className="a-chart-bar">
              <Tabs value={tf} onChange={setTf} label={t("Timeframe")} items={TFS.map((x) => ({ value: x.v, label: x.l }))} />
              <Tabs value={mcap ? "m" : "p"} onChange={(v) => setMcap(v === "m")} label={t("Scale")} items={[{ value: "m", label: t("Market cap") }, { value: "p", label: t("Price") }]} />
              <button type="button" className="a-pill" data-tone={log ? "ink" : "line"} aria-pressed={log} onClick={() => setLog(!log)}>Log</button>
              {shown ? (
                <div className="a-ohlc">
                  <span>O <b>{f(shown.o)}</b></span><span>H <b>{f(shown.h)}</b></span><span>L <b>{f(shown.l)}</b></span>
                  <span>C <b className={shown.c >= shown.o ? "a-up" : "a-down"}>{f(shown.c)}</b></span><span>V <b>{usd(shown.v)}</b></span>
                </div>
              ) : null}
            </div>
            {candles ? <Chart bars={bars} tf={Number(tf)} mcap={mcap} log={log} onHover={setHover} /> : <div className="a-chart"><Sk h="100%" r={0} /></div>}
          </div>

          <Tabs
            kind="line"
            value={tab}
            onChange={setTab}
            label={t("Details")}
            items={[
              { value: "trades", label: t("Trades"), count: compact(c.trades) },
              { value: "holders", label: t("Holders"), count: compact(c.holders) },
              { value: "scan", label: <><Ic n="shield" />{t("Scan")}</> },
              { value: "about", label: t("About") },
            ]}
          />
          {tab === "trades" ? <TradesTab c={c} okbUsd={okbUsd} /> : tab === "holders" ? <HoldersTab c={c} /> : tab === "scan" ? <ScanTab address={c.address} /> : <AboutTab detail={detail} okbUsd={okbUsd} />}
        </div>

        <aside className="a-coin-side">
          <Ticket c={c} okbUsd={okbUsd} />
          <div className="a-panel">
            <div className="a-panel-body" style={{ display: "grid", gap: 9, paddingTop: 14 }}>
              <div className="a-row" style={{ justifyContent: "space-between", fontSize: 13 }}>
                <span className="a-row"><Ic n="spark" />{c.graduated ? t("Graduated") : t("Progress to Graduated")}<Tip text={t("A coin graduates when its market cap first reaches about $60K. It is only a badge: trading stays exactly the same.")} /></span>
                <b className="a-mono">{c.graduated ? "100%" : `${c.progress.toFixed(1)}%`}</b>
              </div>
              <Progress value={c.graduated ? 1 : c.progress / 100} tone="lime" />
            </div>
          </div>
          <ShareEarn c={c} />
          <Earnings detail={detail} okbUsd={okbUsd} />
          <TaxSplit c={c} />
          <div className="a-panel">
            <div className="a-panel-body a-row" style={{ paddingTop: 14, gap: 12 }}>
              <span className="a-avatar" style={{ "--s": "40px", background: "#FDEBDD", color: "#B4470F" } as CSSProperties}><Ic n="bolt" /></span>
              <div className="a-grow">
                <b style={{ fontWeight: 620 }}>{boosted ? t("Boosted for {x}", { x: clock(Number(c.boostedUntil) - now) }) : t("Put this coin in the spotlight")}</b>
                <div className="a-hint">{t("Anyone can boost. It only changes where the coin is shown.")}</div>
              </div>
              <Btn kind="soft" size="s" onClick={() => setBoost(true)}>{t("Boost")}</Btn>
            </div>
          </div>
        </aside>
      </div>

      <div className="a-mobilebar">
        <Btn kind="buy" size="l" block onClick={() => setSheet("buy")}>{t("Buy")}</Btn>
        <Btn kind="sell" size="l" block onClick={() => setSheet("sell")}>{t("Sell")}</Btn>
      </div>
      <Modal open={sheet !== null} onClose={() => setSheet(null)} title={`${c.name} · $${c.symbol}`}>
        {sheet ? <div style={{ margin: "0 -16px -16px" }}><Ticket c={c} okbUsd={okbUsd} initialSide={sheet} /></div> : null}
      </Modal>
      <BoostModal open={boost} onClose={() => setBoost(false)} coin={c} />
    </div>
  );
}
