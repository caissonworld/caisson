"use client";
// CAISSON's own coin: the box on the Board with its address, the "Official" label beside its name in every list,
// and the notice on the page of a coin that only carries our name.
// Lists carry no negative label (owner, 2026-12-29). Which coin is official is decided in lib/app/official.ts only.
import Link from "next/link";
import { useCallback, useState } from "react";
import { useApi } from "@/lib/app/api";
import { bps, quoteAmount, usd } from "@/lib/app/format";
import { useT } from "@/lib/app/i18n";
import { OFFICIAL_COIN, OFFICIAL_HANDLE, OFFICIAL_POST, isOfficial, standingOf, type Standing } from "@/lib/app/official";
import { SOCIAL } from "@/lib/social";
import { GoldCheck } from "../GoldCheck";
import type { Coin, CoinDetail, Holder, Stats } from "@/lib/app/types";
import { Ic } from "./icons";
import { Ticket } from "./Ticket";
import { Addr, Avatar, Btn, Change, Flash, Modal, Sk, Tip } from "./ui";

type Named = Parameters<typeof standingOf>[0];
const PATH = OFFICIAL_COIN ? `/coins/${OFFICIAL_COIN.toLowerCase()}` : null;
const HREF = OFFICIAL_COIN ? `/app/coin/${OFFICIAL_COIN.toLowerCase()}` : "/app";

function useStanding(c: Named | null | undefined): Standing | null {
  const { data } = useApi<CoinDetail>(PATH);
  return c ? standingOf(c, data?.coin) : null;
}

/** For lists: is this one of the coins that only carry our name? */
export function useLookalike(): (c: Named) => boolean {
  const { data } = useApi<CoinDetail>(PATH);
  const own = data?.coin;
  return useCallback((c: Named) => { const s = standingOf(c, own); return s !== null && s !== "official"; }, [own]);
}

/** The metal "Official" label. It draws nothing unless the address is the confirmed one. */
export function OfficialBadge({ c }: { c: { address: string } }) {
  const t = useT();
  if (!isOfficial(c.address)) return null;
  return <span className="a-official"><GoldCheck size={13} />{t("Official")}</span>;
}

/** A coin's name in a list, with the "Official" label right beside it on our own coin. */
export function CoinName({ c, max }: { c: { address: string; name: string }; max?: number }) {
  return <span className="a-namerow"><b className="a-trunc" style={max ? { maxWidth: max } : undefined}>{c.name}</b><OfficialBadge c={c} /></span>;
}

function CopyAddress({ address, kind = "lime" }: { address: string; kind?: "lime" | "line" }) {
  const t = useT();
  const [done, setDone] = useState(false);
  return (
    <button
      type="button"
      className="a-btn"
      data-kind={kind}
      data-size="s"
      onClick={() => void navigator.clipboard?.writeText(address).then(() => { setDone(true); setTimeout(() => setDone(false), 1600); })}
    >
      <span className="a-swap" key={done ? "y" : "n"}><Ic n={done ? "check" : "copy"} />{done ? t("Copied") : t("Copy address")}</span>
    </button>
  );
}

/** The gold tick beside the name on our own coin's page. */
export function OfficialTick({ c }: { c: Named }) {
  const t = useT();
  return standingOf(c) === "official" ? <GoldCheck size={26} label={t("Official")} /> : null;
}

/** Shown on the page of a coin that carries our name but is not ours. */
export function StandingNotice({ c }: { c: Named }) {
  const t = useT();
  const s = useStanding(c);
  if (s !== "other" && s !== "unconfirmed") return null;
  return (
    <div className="a-notofficial" role="note">
      <Ic n="info" />
      {s === "other" ? (
        <>
          <p><b>{t("This is not the official CAISSON coin.")}</b> {t("It was made by a user. The official one has this address:")} <span className="a-mono">{OFFICIAL_COIN}</span></p>
          <Btn kind="dark" size="s" href={HREF} arrow>{t("Open the official coin")}</Btn>
        </>
      ) : (
        <>
          <p><b>{t("CAISSON has not confirmed this coin.")}</b> {t("Anyone can use our name or logo. The official address will be posted on the Board and on {x}.", { x: OFFICIAL_HANDLE })}</p>
          <Btn kind="dark" size="s" href="/app" arrow>{t("Open the Board")}</Btn>
        </>
      )}
    </div>
  );
}

/** Where the tax of our own coin goes, read from the coin itself: "Team wallet", or the split when it has one. */
function TaxTo({ c }: { c: Coin }) {
  const t = useT();
  const rest = 100 - c.platformBps / 100;
  const holders = (rest * c.holderBps) / 10000, burn = (rest * c.burnBps) / 10000, team = rest - holders - burn;
  if (team === 100) return <>{t("Team wallet")} <Addr a={c.creator} /></>;
  return <>{[[team, t("team wallet")], [holders, t("holders")], [burn, t("burn")], [100 - rest, "CAISSON"]].filter(([v]) => (v as number) > 0).map(([v, l]) => `${v}% ${l}`).join(", ")}</>;
}

/** The first thing on the Board. Without a confirmed address it says exactly that. */
export function OfficialCoin() {
  const t = useT();
  const { data } = useApi<CoinDetail>(PATH, 8000);
  const { data: holders } = useApi<Holder[]>(PATH ? `${PATH}/holders` : null, 30000);
  const { data: stats } = useApi<Stats>("/stats", 15000);
  const [buy, setBuy] = useState(false);
  if (!OFFICIAL_COIN) {
    return (
      <section className="a-off" data-pending aria-label={t("Official CAISSON coin")}>
        <img className="a-off-mark" src="/assets/logos/caisson-mark.svg" alt="" />
        <div className="a-off-wait">
          <h2>{t("The official CAISSON coin is not confirmed yet")}</h2>
          <p>{t("Its address will appear here and on {x}. Until then, any coin with our name or logo was not confirmed by us.", { x: OFFICIAL_HANDLE })}</p>
        </div>
        <Btn kind="lime" href={SOCIAL.x} icon="xlogo">{t("Follow {x}", { x: OFFICIAL_HANDLE })}</Btn>
      </section>
    );
  }
  const c = data?.coin;
  const team = holders?.find((h) => h.tag === "creator");
  const a = OFFICIAL_COIN;
  return (
    <>
    <section className="a-off" aria-label={t("Official CAISSON coin")}>
      <div className="a-off-id">
        {c ? <Avatar src={c.image} size={68} /> : <Sk w={68} h={68} r={19} />}
        <div>
          <span className="a-off-tag"><Ic n="check" />{t("Official CAISSON coin")}</span>
          <h2>{c ? <Link href={HREF}>{c.name} <GoldCheck size={26} label={t("Official")} /> <small>${c.symbol}</small></Link> : <Sk w={190} h={28} />}</h2>
        </div>
      </div>
      <div className="a-off-ca">
        <span>{t("The only official address")}</span>
        <code><b>{a.slice(0, 8)}</b>{a.slice(8, -6)}<b>{a.slice(-6)}</b></code>
        <CopyAddress address={a} />
      </div>
      <dl className="a-off-facts">
        <div><dt>{t("Market cap")}</dt><dd>{c ? <><Flash value={c.mcapUsd}>{usd(c.mcapUsd)}</Flash> <Change value={c.change24h} /></> : <Sk w={110} />}</dd></div>
        <div><dt>{t("Trade tax")}</dt><dd>{c ? t("{p} on buys and sells", { p: bps(c.taxBps) }) : <Sk w={130} />}</dd></div>
        <div><dt>{t("Tax goes to")}</dt><dd>{c ? <TaxTo c={c} /> : <Sk w={150} />}</dd></div>
        <div>
          <dt>{t("Team wallet holds")}{c && c.firstBuy !== "0" ? <Tip text={t("The team bought for {x} in the launch transaction, before anyone else and without tax.", { x: quoteAmount(c.firstBuy, c.quote) })} /> : null}</dt>
          <dd>{holders ? (team ? t("{p}% of supply", { p: team.share.toFixed(2) }) : t("Not in the top holders")) : <Sk w={100} />}</dd>
        </div>
      </dl>
      <div className="a-off-cta">
        <Btn kind="primary" size="l" disabled={!c} onClick={() => setBuy(true)}>{t("Buy")} {c ? `$${c.symbol}` : ""}</Btn>
        <Btn kind="line" size="l" href={HREF}>{t("Chart")}</Btn>
      </div>
      <p className="a-off-foot">
        {t("Any other coin with our name or logo was made by a user, not by CAISSON.")}
        {OFFICIAL_POST ? <a href={OFFICIAL_POST} target="_blank" rel="noreferrer"><Ic n="xlogo" />{t("See the address on X")}</a> : null}
      </p>
    </section>
      <Modal open={buy} onClose={() => setBuy(false)} title={c ? `${c.name} · $${c.symbol}` : ""}>
        {c ? <div style={{ margin: "0 -16px -16px" }}><Ticket c={c} okbUsd={stats?.okbUsd ?? 0} /></div> : null}
      </Modal>
    </>
  );
}
