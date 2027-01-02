"use client";
import Link from "next/link";
import { useState } from "react";
import type { Hex } from "viem";
import { affiliateCut } from "@/lib/app/affiliate";
import { useApi, useNow } from "@/lib/app/api";
import { affiliateAbi } from "@/lib/app/chain";
import { ago, bps, cents, quoteAmount, short, usd } from "@/lib/app/format";
import { useT } from "@/lib/app/i18n";
import type { AffiliateView, Coin } from "@/lib/app/types";
import { CopyLink, sharing } from "../Affiliate";
import { coinHref } from "../coin";
import { Ic } from "../icons";
import { CoinName } from "../Official";
import { Addr, Avatar, Btn, CountUp, Empty, QuoteLogo, Sk, Tabs, Tip } from "../ui";
import { useTx, useWallet, xlayer } from "../wallet";

const BATCH = 20; // coins claimed in one transaction

function CoinCell({ c }: { c: Coin }) {
  return (
    <Link href={coinHref(c.address)} className="a-cellcoin">
      <Avatar src={c.image} size={38} />
      <span><CoinName c={c} /><small className="a-row" style={{ gap: 4 }}><QuoteLogo symbol={c.quoteSymbol} />${c.symbol}</small></span>
    </Link>
  );
}

export function AffiliatePage() {
  const t = useT();
  const now = useNow(5);
  const { address, d, pub, openModal } = useWallet();
  const tx = useTx();
  const [which, setWhich] = useState<string | null>(null);
  const [tab, setTab] = useState<"trades" | "claims">("trades");
  const { data: open } = useApi<Coin[]>(d.affiliate ? "/coins?filter=affiliate&sort=trending&limit=100" : null, 12000);
  const { data: mine } = useApi<AffiliateView>(d.affiliate && address ? `/affiliate/${address}` : null, 8000);
  const coins = open?.filter(sharing);
  const ready = (mine?.rows ?? []).filter((r) => r.unclaimed && BigInt(r.unclaimed) > 0n);
  const claim = (list: Hex[], id: string) => {
    setWhich(id);
    return tx.run(t("Claim affiliate earnings"), async (cl) => {
      const call = { account: cl.account!, abi: affiliateAbi, address: d.affiliate!, functionName: "claim", args: [list] } as const;
      await pub.simulateContract(call);
      return cl.writeContract({ ...call, chain: xlayer });
    }, t("Paid to your wallet"));
  };
  const coinOf = (a: string) => mine?.rows.find((r) => r.coin.address === a)?.coin;
  return (
    <div className="a-page">
      <div className="a-pagehead">
        <div>
          <h1 className="a-h1">{t("Bring traders, earn with them")}</h1>
          <p className="a-sub">{t("Pick a coin below and share your link. Whenever someone trades through it, the creator gives you a part of their tax. Traders pay nothing extra.")}</p>
        </div>
        {address ? null : <Btn kind="dark" icon="wallet" onClick={openModal}>{t("Connect wallet")}</Btn>}
      </div>

      {address && !mine && d.affiliate ? <Sk h={86} r={20} /> : null}
      {mine && mine.rows.length > 0 ? (
        <div className="a-statbar">
          <dl className="a-statline">
            <div><dt>{t("Ready to claim")}</dt><dd className="a-up"><CountUp value={mine.unclaimedUsd} format={usd} /></dd><small>{ready.length === 1 ? t("from 1 coin") : t("across {n} coins", { n: ready.length })}</small></div>
            <div><dt>{t("Earned, all time")}</dt><dd><CountUp value={mine.earnedUsd} format={usd} /></dd><small>{t("paid in OKB or the coin's pair")}</small></div>
            <div><dt>{t("Traders you brought")}</dt><dd><CountUp value={mine.traders} format={(n) => String(Math.round(n))} /></dd><small>{t("counted once per coin")}</small></div>
          </dl>
          <Btn kind="lime" disabled={!ready.length || tx.busy} step={which === "all" ? tx.step : "idle"} onClick={() => void claim(ready.slice(0, BATCH).map((r) => r.coin.address), "all")}>{t("Claim all")}</Btn>
        </div>
      ) : null}

      {mine && mine.rows.length > 0 ? (
        <>
          <div className="a-tablewrap">
            <table className="a-table" data-cards>
              <thead><tr><th>{t("Coin")}</th><th>{t("Traders")}</th><th>{t("Trades")}</th><th>{t("Earned")}</th><th>{t("To claim")}</th><th /></tr></thead>
              <tbody>
                {mine.rows.map((r) => (
                  <tr key={r.coin.address}>
                    <td><CoinCell c={r.coin} /></td>
                    <td data-wide>{r.traders}</td>
                    <td data-wide>{r.trades}</td>
                    <td data-wide>{quoteAmount(r.earned, r.coin.quote)}<div className="a-mute" style={{ fontSize: 11.5 }}>{usd(r.earnedUsd)}</div></td>
                    <td><b>{quoteAmount(r.unclaimed ?? "0", r.coin.quote)}</b><div className="a-mute" style={{ fontSize: 11.5 }}>{usd(r.unclaimedUsd ?? 0)}</div></td>
                    <td>
                      <span className="a-row" style={{ justifyContent: "flex-end", gap: 6 }}>
                        <Btn kind="dark" size="s" disabled={!r.unclaimed || r.unclaimed === "0" || tx.busy} step={which === r.coin.address ? tx.step : "idle"} onClick={() => void claim([r.coin.address], r.coin.address)}>{t("Claim")}</Btn>
                        {sharing(r.coin) ? <CopyLink coin={r.coin} kind="soft" size="s" /> : <span className="a-pill">{t("Closed")}<Tip text={t("The creator no longer shares new trades. What you earned before is still yours to claim.")} /></span>}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {mine.trades.length + mine.claims.length > 0 ? (
            <div className="a-panel">
              <div className="a-panel-body" style={{ paddingTop: 10 }}>
                <Tabs kind="line" value={tab} onChange={setTab} label={t("History")} items={[{ value: "trades", label: t("Trades that paid you"), count: mine.trades.length }, { value: "claims", label: t("Claims"), count: mine.claims.length }]} />
                <div className="a-timeline" style={{ paddingTop: 12 }}>
                  {(tab === "trades"
                    ? mine.trades.slice(0, 10).map((x) => ({ id: x.id, head: `${short(x.trader, 6, 4)} · ${x.isBuy ? t("Buy") : t("Sell")} $${coinOf(x.coin)?.symbol ?? ""}`, amount: quoteAmount(x.amount, coinOf(x.coin)?.quote ?? "0x"), at: x.timestamp, tx: x.txHash }))
                    : mine.claims.slice(0, 10).map((x) => ({ id: x.id, head: t("Claimed"), amount: quoteAmount(x.amount, x.quote), at: x.timestamp, tx: x.txHash }))
                  ).map((x) => (
                    <div key={x.id} className="a-tl">
                      <span>{x.head}</span>
                      <b className="a-mono">{x.amount}</b>
                      <span className="a-row a-mute" style={{ fontSize: 12.5 }}>{now ? ago(x.at, now) : ""}<Addr a={x.tx} tx /></span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          ) : null}
        </>
      ) : null}

      <h2 className="a-h3" style={{ marginTop: 8 }}>{t("Coins that share with you")}</h2>
      {d.affiliate && !coins ? <Sk h={280} r={20} /> : !coins?.length ? (
        <Empty icon="share" title={t("No coin shares its tax yet")}>{t("Creators open this for their own coins.")}<Btn kind="dark" href="/app/creators" arrow>{t("Open it for my coin")}</Btn></Empty>
      ) : (
        <div className="a-tablewrap">
          <table className="a-table" data-cards>
            <thead><tr><th>{t("Coin")}</th><th>{t("Your share")}<Tip text={t("Your part of the creator's tax.")} /></th><th>{t("Per $100 traded")}</th><th>{t("24h volume")}</th><th>{t("Market cap")}</th><th /></tr></thead>
            <tbody>
              {coins.map((c) => (
                <tr key={c.address}>
                  <td><CoinCell c={c} /></td>
                  <td><span className="a-pill" data-tone="lime">{bps(c.affiliateBps)}</span></td>
                  <td><b>{cents(affiliateCut(c, c.affiliateBps, 100))}</b><small>{t("per $100 traded")}</small></td>
                  <td data-wide>{usd(c.volume24hUsd)}</td>
                  <td data-wide>{usd(c.mcapUsd)}</td>
                  <td><span className="a-row" style={{ justifyContent: "flex-end" }}><CopyLink coin={c} size="s" /></span></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <p className="a-hint">{t("The first buy someone makes through your link ties them to you for that coin. Their later trades on CAISSON count too. Your own trades do not.")}</p>
    </div>
  );
}
