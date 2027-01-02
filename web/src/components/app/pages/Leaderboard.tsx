"use client";
// Three boards on one page: creators by tax kept, traders by volume, affiliates by what their links earned.
import Link from "next/link";
import { useState } from "react";
import { useApi } from "@/lib/app/api";
import { compact, short, usd } from "@/lib/app/format";
import { plural, useT } from "@/lib/app/i18n";
import type { Leaderboard as LB, Standing } from "@/lib/app/types";
import { coinHref } from "../coin";
import { Ic } from "../icons";
import { Addr, Avatar, Btn, CountUp, Jazz, Sk, Tabs } from "../ui";
import { useWallet } from "../wallet";

type Key = "creators" | "traders" | "affiliates";
const BOARDS: { key: Key; icon: string; label: string; by: string; head: string; cta: string; href: string }[] = [
  { key: "creators", icon: "rocket", label: "Creators", by: "Ranked by trade tax earned", head: "Tax earned", cta: "Launch a coin", href: "/app/launch" },
  { key: "traders", icon: "candles", label: "Traders", by: "Ranked by volume traded", head: "Volume", cta: "Find a coin to trade", href: "/app/explore" },
  { key: "affiliates", icon: "share", label: "Affiliates", by: "Ranked by what their links earned", head: "Earned", cta: "Get your link", href: "/app/affiliate" },
];
const same = (a?: string | null, b?: string | null) => !!a && !!b && a.toLowerCase() === b.toLowerCase();

export function Leaderboard() {
  const t = useT();
  const { address, d } = useWallet();
  const [key, setKey] = useState<Key>("creators");
  const [days, setDays] = useState<"1" | "7" | "30">("7");
  const { data } = useApi<LB>(`/leaderboard?days=${days}`, 30000);
  const boards = BOARDS.filter((b) => b.key !== "affiliates" || d.affiliate);
  const board = boards.find((b) => b.key === key) ?? boards[0]!;
  const rows = data?.[board.key] ?? [];
  const compared = (data?.totals[board.key].before ?? 0) > 0;
  const mine = rows.findIndex((r) => same(r.address, address));
  const what = (r: Standing) =>
    board.key === "creators" ? plural(t, r.coins, "{n} coin", "{n} coins")
    : board.key === "traders" ? plural(t, r.trades, "{n} trade", "{n} trades")
    : plural(t, r.traders ?? 0, "{n} trader brought", "{n} traders brought");
  return (
    <div className="a-page">
      <div className="a-pagehead">
        <div>
          <h1 className="a-h1">{t("Leaderboard")}</h1>
          <p className="a-sub">{t("Who is on top right now. Ranks only: no prizes are promised.")}</p>
        </div>
        <Tabs value={days} onChange={setDays} label={t("Period")} items={[{ value: "1", label: t("24 hours") }, { value: "7", label: t("7 days") }, { value: "30", label: t("30 days") }]} />
      </div>

      <section className="a-lb" aria-label={t(board.label)}>
        <div className="a-lb-side">
          <div className="a-lb-pick" role="tablist" aria-label={t("Board")}>
            {boards.map((b) => (
              <button key={b.key} type="button" role="tab" aria-selected={b.key === board.key} onClick={() => setKey(b.key)}>
                <Ic n={b.icon} />
                <span><b>{t(b.label)}</b><small>{t(b.by)}</small></span>
                <em>{data ? compact(data.totals[b.key].people) : "…"}</em>
              </button>
            ))}
          </div>
          <You board={board} rows={rows} at={mine} ready={!!data} />
        </div>
        <ol className="a-lb-steps" aria-label={t("Top three")}>
          {[1, 0, 2].map((i) => (
            <Step key={i} i={i} r={rows[i]} ready={!!data} me={i === mine} what={rows[i] ? what(rows[i]) : ""} compared={compared} />
          ))}
        </ol>
      </section>

      {!data ? <Sk h={260} r={20} /> : rows.length > 3 ? (
        <div className="a-tablewrap">
          <table className="a-table a-lb-table">
            <thead><tr><th>{t("Rank")}</th><th>{t("Wallet")}</th><th data-opt>{t("Coins")}</th><th data-opt>{t("To move up")}</th><th>{t(board.head)}</th></tr></thead>
            <tbody>
              {rows.slice(3).map((r, k) => {
                const i = k + 3, gap = rows[i - 1]!.usd - r.usd;
                return (
                  <tr key={r.address} data-me={i === mine || undefined}>
                    <td className="a-txt"><span className="a-lb-rank"><b>{i + 1}</b>{compared ? <Move by={r.move} /> : null}</span></td>
                    <td className="a-txt">
                      <span className="a-row" style={{ gap: 12 }}>
                        <Art r={r} size={38} />
                        <span style={{ minWidth: 0 }}>
                          <span className="a-row"><Addr a={r.address} head={6} tail={4} />{i === mine ? <span className="a-pill" data-tone="lime">{t("You")}</span> : null}</span>
                          <small className="a-mute">{what(r)}</small>
                        </span>
                      </span>
                    </td>
                    <td data-opt><span className="a-lb-coins">{r.top.map((x) => <Link key={x.coin} href={coinHref(x.coin)}>${x.coinInfo.symbol}</Link>)}{r.coins > r.top.length ? <small>+{r.coins - r.top.length}</small> : null}</span></td>
                    <td data-opt className="a-mute">{gap > 0 ? t("{x} more", { x: usd(gap) }) : t("Tied")}</td>
                    <td><b>{usd(r.usd)}</b></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : null}
    </div>
  );
}

/** The wallet's face on the board: the coin that did the most for it. */
function Art({ r, size }: { r: Standing; size: number }) {
  const first = r.top[0]?.coinInfo;
  return first?.image ? <Avatar src={first.image} size={size} alt={`$${first.symbol}`} /> : <Jazz address={r.address} size={size} />;
}

function Move({ by }: { by: number | null }) {
  const t = useT();
  if (by === 0) return null;
  if (by === null) return <span className="a-lb-move" title={t("Was not on this board in the period before")}>{t("New")}</span>;
  return <span className="a-lb-move" data-dir={by > 0 ? "up" : "down"} title={t("Places since the period before")}><Ic n={by > 0 ? "up" : "down"} />{Math.abs(by)}</span>;
}

function Step({ i, r, ready, me, what, compared }: { i: number; r?: Standing; ready: boolean; me: boolean; what: string; compared: boolean }) {
  const t = useT();
  const first = r?.top[0]?.coinInfo;
  return (
    <li className="a-lb-step" data-rank={i + 1} style={{ order: [1, 0, 2][i] }}>
      <div className="a-lb-rise">
        {r ? (
          <div className="a-lb-who" key={r.address}>
            <span className="a-lb-art"><Art r={r} size={0} />{first ? <Link href={coinHref(r.top[0]!.coin)}>${first.symbol}</Link> : null}</span>
            <span className="a-row a-lb-addr"><Addr a={r.address} head={6} tail={4} />{me ? <span className="a-pill" data-tone="ink">{t("You")}</span> : null}</span>
          </div>
        ) : (
          <div className="a-lb-who"><span className="a-lb-art" data-free><Ic n="user" /></span><span className="a-lb-addr">{ready ? t("This place is free") : "…"}</span></div>
        )}
        <div className="a-lb-block">
          <span className="a-lb-num" aria-label={t("Rank {n}", { n: i + 1 })}>{i + 1}</span>
          {r ? <b className="a-mono"><CountUp value={r.usd} format={usd} /></b> : null}
          {r ? <small>{what}{compared ? <Move by={r.move} /> : null}</small> : null}
        </div>
      </div>
    </li>
  );
}

/** Where the visitor stands, and the one thing that would move them up. */
function You({ board, rows, at, ready }: { board: (typeof BOARDS)[number]; rows: Standing[]; at: number; ready: boolean }) {
  const t = useT();
  const { address, openModal } = useWallet();
  const r = rows[at];
  const go = <Btn kind="lime" href={board.href} arrow>{t(board.cta)}</Btn>;
  if (!address) return <div className="a-lb-you"><div><b>{t("Where are you?")}</b><span>{t("Connect your wallet to see your place.")}</span></div><Btn kind="lime" icon="wallet" onClick={openModal}>{t("Connect wallet")}</Btn></div>;
  if (!ready) return <div className="a-lb-you"><div><b>…</b><span>{short(address, 6, 4)}</span></div></div>;
  if (!r) return <div className="a-lb-you"><div><b>{rows.length < 100 ? t("You are not here yet") : t("You are not in the top 100 yet")}</b><span>{rows.length < 3 ? t("A place on the podium is free.") : t("{x} takes you to third place.", { x: usd(rows[2]!.usd) })}</span></div>{go}</div>;
  const above = rows[at - 1], below = rows[at + 1];
  return (
    <div className="a-lb-you">
      <div>
        <b>{t("You are number {n}", { n: at + 1 })}</b>
        <span>{above ? t("{x} more and you pass number {n}.", { x: usd(above.usd - r.usd), n: at }) : below ? t("{x} ahead of number 2.", { x: usd(r.usd - below.usd) }) : t("Nobody else is here yet.")}</span>
      </div>
      {go}
    </div>
  );
}
