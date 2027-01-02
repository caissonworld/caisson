"use client";
// Creator Center: one place for a creator. Pick a coin on the left, everything you can do with it is on the right.
import Link from "next/link";
import { useEffect, useState, type ReactNode } from "react";
import { useApi, useNow } from "@/lib/app/api";
import { creatorPart } from "@/lib/app/affiliate";
import { ago, bps, clock, compact, dateTime, quoteAmount, usd } from "@/lib/app/format";
import { useT } from "@/lib/app/i18n";
import type { Claim, CreatorView } from "@/lib/app/types";
import { CloseAffiliate, OfferModal } from "../Affiliate";
import { BoostModal } from "../Boost";
import { coinHref, isBoosted, taxParts } from "../coin";
import { Ic } from "../icons";
import { CoinName } from "../Official";
import { Addr, Avatar, Btn, Change, CountUp, Empty, Modal, QuoteLogo, Sk } from "../ui";
import { useWallet } from "../wallet";
import { ClaimBtn, ConnectGate, EditProfile, ShareCard } from "./Account";

type Mine = CreatorView["coins"][number];
type Sheet = "affiliate" | "edit" | "share" | "boost";
const LINKS = [["website", "Website"], ["x", "X"], ["telegram", "Telegram"]] as const;

export function CreatorCenter() {
  const t = useT();
  const { address } = useWallet();
  const { data } = useApi<CreatorView>(address ? `/creator/${address}` : null, 8000);
  const [picked, setPicked] = useState<string | null>(null);
  const [sheet, setSheet] = useState<Sheet | null>(null);
  // Links from elsewhere: ?coin=0x… opens that coin, ?edit=0x… and ?affiliate=0x… also open the form.
  useEffect(() => {
    if (!data) return;
    const q = new URLSearchParams(location.search);
    const want = (q.get("coin") ?? q.get("edit") ?? q.get("affiliate"))?.toLowerCase();
    if (!want) return;
    if (data.coins.some((x) => x.address.toLowerCase() === want)) {
      setPicked(want);
      if (q.has("edit")) setSheet("edit");
      if (q.has("affiliate")) setSheet("affiliate");
    }
    history.replaceState(null, "", location.pathname);
  }, [data]);
  const coin = data?.coins.find((c) => c.address.toLowerCase() === picked) ?? data?.coins[0];
  const close = () => setSheet(null);
  return (
    <div className="a-page">
      <div className="a-pagehead">
        <div>
          <h1 className="a-h1">{t("Creator Center")}</h1>
          <p className="a-sub">{t("All your coins in one place. Pick one and run it from here.")}</p>
        </div>
        <Btn kind="primary" href="/app/launch" icon="rocket">{t("Launch a coin")}</Btn>
      </div>
      {!address ? (
        <ConnectGate
          icon="user"
          title={t("Connect the wallet you launched with")}
          points={[
            ["coins", t("Claim whenever you like"), t("Your share of the trade tax builds up in the asset your coin is priced in and is yours to claim at any time.")],
            ["edit", t("Edit links and description"), t("Sign a message to update them. The name, ticker and terms stay fixed.")],
            ["share", t("Share and boost"), t("Make a card for X in one click, or put your coin in a spotlight slot.")],
          ]}
        />
      ) : !data ? (
        <div className="a-cc"><Sk h={220} r={20} /><Sk h={520} r={20} /></div>
      ) : !coin ? (
        <Empty icon="rocket" title={t("You have not launched a coin yet")}>{t("Launching is free: you only pay gas.")}<Btn kind="primary" href="/app/launch" arrow>{t("Launch your first coin")}</Btn></Empty>
      ) : (
        <div className="a-cc">
          <aside className="a-cc-side">
            <div className="a-cc-sum">
              <span>{t("Ready to claim")}</span>
              <b><CountUp value={data.unclaimedUsd} format={usd} /></b>
              <small>{t(data.coins.length === 1 ? "{x} earned on 1 coin" : "{x} earned on {n} coins", { x: usd(data.earnedUsd), n: data.coins.length })}</small>
            </div>
            <div className="a-cc-list" role="group" aria-label={t("Your coins")}>
              {data.coins.map((c) => (
                <button key={c.address} type="button" aria-pressed={c.address === coin.address} onClick={() => setPicked(c.address.toLowerCase())}>
                  <Avatar src={c.image} size={38} />
                  <span><b>{c.name}</b><small>${c.symbol}</small></span>
                  <em data-due={(c.unclaimedUsd ?? 0) > 0 || undefined}>{usd(c.unclaimedUsd ?? 0)}</em>
                </button>
              ))}
            </div>
          </aside>
          <Panel key={coin.address} c={coin} claims={data.claims.filter((x) => x.coin?.toLowerCase() === coin.address.toLowerCase())} open={setSheet} />
        </div>
      )}
      {coin ? (
        <>
          <Modal open={sheet === "edit"} onClose={close} title={t("Edit profile")} width={460}>{sheet === "edit" ? <EditProfile coin={coin} onClose={close} /> : null}</Modal>
          <Modal open={sheet === "share"} onClose={close} title={t("Share card")} width={560}>{sheet === "share" ? <ShareCard coin={coin} /> : null}</Modal>
          {sheet === "boost" ? <BoostModal open onClose={close} coin={coin} /> : null}
          <OfferModal coin={sheet === "affiliate" ? coin : null} onClose={close} />
        </>
      ) : null}
    </div>
  );
}

/** One thing the creator can do: what it is, how it stands now, and its buttons. */
function Act({ icon, title, state, children, actions }: { icon: string; title: string; state?: ReactNode; children: ReactNode; actions?: ReactNode }) {
  return (
    <section className="a-act">
      <span className="a-act-ic"><Ic n={icon} /></span>
      <div className="a-act-main">
        <h3>{title}{state}</h3>
        <p>{children}</p>
      </div>
      {actions ? <div className="a-act-do">{actions}</div> : null}
    </section>
  );
}

function Panel({ c, claims, open }: { c: Mine; claims: Claim[]; open: (s: Sheet) => void }) {
  const t = useT();
  const { d } = useWallet();
  const now = useNow(5);
  const owed = c.unclaimed ? BigInt(c.unclaimed) : 0n;
  const boosted = isBoosted(c, now);
  const set = LINKS.filter(([k]) => c.links[k]).map(([, label]) => t(label));
  const part = taxParts(c);
  const pct = (n: number) => `${n.toFixed(n % 1 ? 1 : 0)}%`;
  return (
    <div className="a-panel a-cc-main">
      <header className="a-cc-head">
        <Avatar src={c.image} size={56} />
        <div>
          <h2><CoinName c={c} /></h2>
          <small className="a-row" style={{ gap: 5 }}><QuoteLogo symbol={c.quoteSymbol} />${c.symbol} · {now ? ago(c.createdAt, now) : ""}</small>
        </div>
        <Btn kind="soft" size="s" href={coinHref(c.address)} arrow>{t("Coin page")}</Btn>
      </header>
      <dl className="a-cc-facts">
        <div><dt>{t("Market cap")}</dt><dd>{usd(c.mcapUsd)}</dd></div>
        <div><dt>{t("24h")}</dt><dd><Change value={c.change24h} /></dd></div>
        <div><dt>{t("24h volume")}</dt><dd>{usd(c.volume24hUsd)}</dd></div>
        <div><dt>{t("Holders")}</dt><dd>{compact(c.holders)}</dd></div>
      </dl>

      <div className="a-cc-pay">
        <div>
          <span>{t("Ready to claim")}</span>
          <b>{quoteAmount(owed, c.quote)}</b>
          <small>{usd(c.unclaimedUsd ?? 0)} · {t("{x} earned so far", { x: quoteAmount(c.creatorEarned, c.quote) })}</small>
        </div>
        <ClaimBtn coin={c} fn="claimCreatorFees" amount={owed} label={t("Claim creator tax")} size="l" />
      </div>

      {d.affiliate ? (
        creatorPart(c) === 0 ? (
          <Act icon="gift" title={t("Affiliate")}>{t("This coin gives all of its tax to holders and the buyback. There is no creator part to share.")}</Act>
        ) : c.affiliateBps > 0 ? (
          <Act
            icon="gift"
            title={t("Affiliate")}
            state={<span className="a-pill" data-tone="lime">{t("Open at {p}", { p: bps(c.affiliateBps) })}</span>}
            actions={<><Btn kind="soft" onClick={() => open("affiliate")}>{t("Change share")}</Btn><CloseAffiliate c={c} /></>}
          >
            {t("People who bring buyers get {p} of your tax. Paid to them so far: {x}.", { p: bps(c.affiliateBps), x: quoteAmount(c.affiliateEarned, c.quote) })}
          </Act>
        ) : (
          <Act icon="gift" title={t("Affiliate")} state={<span className="a-pill">{t("Closed")}</span>} actions={<Btn kind="dark" onClick={() => open("affiliate")}>{t("Open affiliate")}</Btn>}>
            {t("Let people share your coin with their own link. When they bring a buyer, they get a part of your tax.")}
          </Act>
        )
      ) : null}
      <Act icon="edit" title={t("Profile")} state={set.length < LINKS.length ? <span className="a-pill" data-tone="line">{t("{n} of 3 links", { n: set.length })}</span> : null} actions={<Btn kind="soft" onClick={() => open("edit")}>{t("Edit")}</Btn>}>
        {set.length ? t("Shown now: {x}. You can change the links and the description.", { x: set.join(", ") }) : t("No links yet. Add a website, X or Telegram so people can find you.")}
      </Act>
      <Act
        icon="bolt"
        title={t("Boost")}
        state={boosted ? <span className="a-pill" data-tone="orange">{t("{x} left", { x: clock(Number(c.boostedUntil) - now) })}</span> : null}
        actions={<Btn kind="soft" onClick={() => open("boost")}>{t("Boost")}</Btn>}
      >
        {boosted ? t("Your coin is at the top of the Board now.") : t("Pay to show your coin at the top of the Board.")}
      </Act>
      <Act icon="image" title={t("Share card")} actions={<Btn kind="soft" onClick={() => open("share")}>{t("Make a card")}</Btn>}>
        {t("A ready picture of your coin to post on X.")}
      </Act>
      <Act icon="lock" title={t("Trade tax")} state={<span className="a-pill" data-tone="line">{t("Cannot be changed")}</span>}>
        {t("{p} of every trade.", { p: bps(c.taxBps) })}{" "}
        {[part.creator > 0 && `${t("You")} ${pct(part.creator)}`, part.holders > 0 && `${t("Holders")} ${pct(part.holders)}`, part.burn > 0 && `${t("Buyback and burn")} ${pct(part.burn)}`, part.platform > 0 && `CAISSON ${pct(part.platform)}`].filter(Boolean).join(" · ")}
      </Act>

      {claims.length ? (
        <div className="a-cc-log">
          <h3>{t("Claimed before")}</h3>
          <div className="a-timeline">
            {claims.slice(0, 6).map((x) => (
              <div key={x.id} className="a-tl">
                <b className="a-mono">{quoteAmount(x.amount, x.quote)}</b>
                <span />
                <span className="a-row a-mute" style={{ fontSize: 12.5 }}>{dateTime(x.timestamp)}<Addr a={x.txHash} tx /></span>
              </div>
            ))}
          </div>
        </div>
      ) : null}
      {d.affiliate ? <p className="a-cc-foot">{t("Do you share links to other coins?")} <Link href="/app/affiliate">{t("See your affiliate earnings")}</Link></p> : null}
    </div>
  );
}
