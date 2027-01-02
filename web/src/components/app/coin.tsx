"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useNow } from "@/lib/app/api";
import { ago, bps, compact, price, quoteAmount, short, usd } from "@/lib/app/format";
import { useT } from "@/lib/app/i18n";
import { useTint } from "@/lib/app/tint";
import type { Coin, TapeTrade } from "@/lib/app/types";
import { Ic } from "./icons";
import { CoinName, OfficialBadge } from "./Official";
import { isOfficial } from "@/lib/app/official";
import { GoldCheck } from "../GoldCheck";
import { Avatar, Change, Flash, Jazz, Progress, QuoteLogo, Sk, Spark } from "./ui";

export const coinHref = (address: string) => `/app/coin/${address.toLowerCase()}`;
/** Who gets the trade tax, in percent of the tax. Fixed at launch. */
export function taxParts(c: Pick<Coin, "platformBps" | "holderBps" | "burnBps">) {
  const platform = c.platformBps / 100, rest = 100 - platform;
  const holders = (rest * c.holderBps) / 10000, burn = (rest * c.burnBps) / 10000;
  return { creator: rest - holders - burn, holders, burn, platform };
}
export const isBoosted = (c: Coin, now: number) => !!c.boostedUntil && Number(c.boostedUntil) > now;

/** The small facts that set one coin apart from another: type, sniper rule, boost, graduation. */
export function Chips({ c, now, max = 4, named }: { c: Coin; now: number; max?: number; named?: boolean }) {
  const t = useT();
  const ours = !named && isOfficial(c.address); // named: the name beside it already carries the label
  const out = [];
  if (ours) out.push(<OfficialBadge key="o" c={c} />);
  if (isBoosted(c, now)) out.push(<span key="b" className="a-pill" data-tone="orange"><Ic n="bolt" />{t("Boosted")}</span>);
  if (c.graduated) out.push(<span key="g" className="a-pill" data-tone="ink"><Ic n="spark" />{t("Graduated")}</span>);
  if (c.dividend) out.push(<span key="d" className="a-pill" data-tone="lime"><Ic n="gift" />{t("Dividend")}</span>);
  if (c.antiSnipe) out.push(<span key="s" className="a-pill" title={t("Anti-sniper rule was on at launch")}><Ic n="shield" />{t("Anti-sniper")}</span>);
  out.push(<span key="t" className="a-pill a-mono" data-tone="line">{t("Tax")} {bps(c.taxBps)}</span>);
  return <>{out.slice(0, ours ? max + 1 : max)}</>;
}

export function CoinCard({ c, fresh }: { c: Coin; fresh?: boolean }) {
  const t = useT();
  const now = useNow(5);
  const boosted = isBoosted(c, now);
  const tint = useTint(c.image, boosted);
  return (
    <Link href={coinHref(c.address)} className="a-card" data-new={fresh || undefined} data-boost={boosted || undefined} style={boosted ? tint : undefined}>
      <div className="a-card-top">
        <Avatar src={c.image} size={52} />
        <div className="a-card-name">
          <CoinName c={c} />
          <span className="a-row" style={{ gap: 5 }}><QuoteLogo symbol={c.quoteSymbol} />${c.symbol}</span>
        </div>
        <Change value={c.change24h} />
      </div>
      <div className="a-card-mid">
        <div>
          <span className="a-k">{t("Market cap")}</span>
          <Flash value={c.mcapUsd} className="a-big">{usd(c.mcapUsd)}</Flash>
        </div>
        <Spark data={c.spark} up={c.change24h >= 0} fill />
      </div>
      <div className="a-card-prog">
        <div>
          <span>{c.graduated ? t("Graduated") : t("To graduate")}</span>
          <span className="a-mono">{c.graduated ? "100%" : `${c.progress.toFixed(1)}%`}</span>
        </div>
        <Progress value={c.graduated ? 1 : c.progress / 100} tone={c.graduated || c.progress > 60 ? "lime" : undefined} />
      </div>
      <dl className="a-card-stats">
        <div className="a-kv"><dt>{t("24h volume")}</dt><dd>{usd(c.volume24hUsd)}</dd></div>
        <div className="a-kv"><dt>{t("Holders")}</dt><dd>{compact(c.holders)}</dd></div>
        <div className="a-kv"><dt>{t("Trades")}</dt><dd>{compact(c.trades)}</dd></div>
      </dl>
      <div className="a-card-foot">
        <Chips c={c} now={now} max={3} named />
        <span className="a-age">{now ? ago(c.createdAt, now) : ""}</span>
      </div>
    </Link>
  );
}

export function CoinCardSk() {
  return (
    <div className="a-card" aria-hidden="true">
      <div className="a-card-top"><Sk w={52} h={52} r={14} /><div className="a-card-name" style={{ gap: 6 }}><Sk w="70%" h={15} /><Sk w="40%" h={12} /></div></div>
      <Sk h={44} />
      <Sk h={6} />
      <div className="a-card-stats"><Sk h={28} /><Sk h={28} /><Sk h={28} /></div>
      <Sk w="60%" h={22} r={11} />
    </div>
  );
}

export type SortKey = "mcap" | "change" | "vol" | "holders" | "age" | "price" | "tax";

/** Dense markets table. Rows are links (the whole row is clickable). */
export function CoinTable({ coins, sort, onSort, compactRows, rankFrom = 1 }: { coins: Coin[]; sort?: { key: SortKey; desc: boolean }; onSort?: (k: SortKey) => void; compactRows?: boolean; rankFrom?: number }) {
  const t = useT();
  const now = useNow(5);
  const router = useRouter();
  const Th = ({ k, children }: { k: SortKey; children: string }) => (
    <th>
      {onSort ? (
        <button type="button" aria-pressed={sort?.key === k} onClick={() => onSort(k)}>
          {children}
          {sort?.key === k ? <Ic n={sort.desc ? "down" : "up"} /> : null}
        </button>
      ) : children}
    </th>
  );
  return (
    <div className="a-tablewrap">
      <table className="a-table" data-compact={compactRows || undefined}>
        <thead>
          <tr>
            <th>{t("Coin")}</th>
            <Th k="price">{t("Price")}</Th>
            <Th k="change">{t("24h")}</Th>
            <Th k="mcap">{t("Market cap")}</Th>
            <Th k="vol">{t("24h volume")}</Th>
            <Th k="holders">{t("Holders")}</Th>
            <Th k="tax">{t("Tax")}</Th>
            <Th k="age">{t("Age")}</Th>
            <th>{t("Last 24h")}</th>
          </tr>
        </thead>
        <tbody>
          {coins.map((c, i) => (
            <tr key={c.address} data-href onClick={() => router.push(coinHref(c.address))}>
              <td>
                <Link href={coinHref(c.address)} className="a-cellcoin" onClick={(e) => e.stopPropagation()}>
                  <span className="a-rank">{rankFrom + i}</span>
                  <Avatar src={c.image} size={34} />
                  <span>
                    <CoinName c={c} />
                    <small className="a-row" style={{ gap: 4 }}><QuoteLogo symbol={c.quoteSymbol} />${c.symbol}{c.dividend ? <span className="a-pill" data-tone="lime" style={{ height: 16, padding: "0 5px", fontSize: 10 }}>{t("Dividend")}</span> : null}{isBoosted(c, now) ? <span className="a-pill" data-tone="orange" style={{ height: 16, padding: "0 5px", fontSize: 10 }}><Ic n="bolt" />{t("Boosted")}</span> : null}</small>
                  </span>
                </Link>
              </td>
              <td><Flash value={c.priceUsd}>{price(c.priceUsd)}</Flash></td>
              <td><Change value={c.change24h} /></td>
              <td>{usd(c.mcapUsd)}</td>
              <td>{usd(c.volume24hUsd)}</td>
              <td>{compact(c.holders)}</td>
              <td>{bps(c.taxBps)}</td>
              <td>{now ? ago(c.createdAt, now) : ""}</td>
              <td><Spark data={c.spark} up={c.change24h >= 0} /></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** One line of the live trade feed. */
export function FeedRow({ tr, fresh, now }: { tr: TapeTrade; fresh?: boolean; now: number }) {
  const t = useT();
  return (
    <Link href={coinHref(tr.coin)} className="a-feedrow" data-new={fresh || undefined}>
      <Avatar src={tr.coinInfo.image} size={32} />
      <div>
        <span className="a-trunc">
          <b className={tr.isBuy ? "a-up" : "a-down"}>{tr.isBuy ? t("Buy") : t("Sell")}</b> <b>${tr.coinInfo.symbol}</b>{isOfficial(tr.coinInfo.address) ? <GoldCheck size={13} label={t("Official")} /> : null}
        </span>
        <small className="a-row" style={{ gap: 5 }}><Jazz address={tr.trader} size={12} />{short(tr.trader, 6, 4)}</small>
      </div>
      <div className="a-amt">
        <div>{quoteAmount(tr.quoteAmount, tr.coinInfo.quote)}</div>
        <small>{now ? ago(tr.timestamp, now) : ""}</small>
      </div>
    </Link>
  );
}
