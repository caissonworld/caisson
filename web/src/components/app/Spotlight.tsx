"use client";
// The paid spotlight: up to three boosted coins as living posters. Used on the Board, the Boost page and as the
// preview inside the boost form, so a buyer sees exactly what they pay for.
import Link from "next/link";
import { useEffect, useRef, useState, type CSSProperties } from "react";
import { useApi, useNow } from "@/lib/app/api";
import { ago, clock, quoteAmount, units, usd } from "@/lib/app/format";
import { useT } from "@/lib/app/i18n";
import { OFFICIAL_COIN, OFFICIAL_SPOT_SECONDS, OFFICIAL_SPOT_UNTIL } from "@/lib/app/official";
import { useTint } from "@/lib/app/tint";
import { GoldCheck } from "../GoldCheck";
import type { Boosts, Coin, CoinDetail, Stats, TapeTrade } from "@/lib/app/types";
import { coinHref } from "./coin";
import { OfficialBadge } from "./Official";
import { Ic } from "./icons";
import { Ticket } from "./Ticket";
import { Btn, Flash, Modal, QuoteLogo, Sk, Spark } from "./ui";

/** The picture drifts against the pointer and a soft light follows it. Both ease towards the pointer, never jump. */
function usePointerLight(on: boolean) {
  const card = useRef<HTMLElement>(null);
  const art = useRef<HTMLSpanElement>(null);
  const light = useRef<HTMLElement>(null);
  useEffect(() => {
    const el = card.current;
    if (!on || !el || !window.matchMedia("(hover:hover) and (pointer:fine) and (prefers-reduced-motion:no-preference)").matches) return;
    let raf = 0, x = 0, y = 0, tx = 0, ty = 0, w = 1, h = 1;
    const tick = () => {
      x += (tx - x) * 0.12;
      y += (ty - y) * 0.12;
      if (art.current) art.current.style.transform = `translate3d(${(-x * 14).toFixed(2)}px,${(-y * 10).toFixed(2)}px,0)`;
      if (light.current) light.current.style.transform = `translate3d(${((x + 0.5) * w).toFixed(1)}px,${((y + 0.5) * h).toFixed(1)}px,0)`;
      raf = Math.abs(tx - x) + Math.abs(ty - y) > 0.002 ? requestAnimationFrame(tick) : 0;
    };
    const go = () => { if (!raf) raf = requestAnimationFrame(tick); };
    let box: DOMRect | null = null;
    const enter = () => { box = el.getBoundingClientRect(); w = box.width; h = box.height; };
    const move = (e: PointerEvent) => {
      if (!box) enter();
      const r = el.getBoundingClientRect();
      tx = (e.clientX - r.left) / w - 0.5;
      ty = (e.clientY - r.top) / h - 0.5;
      go();
    };
    const leave = () => { tx = 0; ty = 0; go(); };
    el.addEventListener("pointerenter", enter);
    el.addEventListener("pointermove", move);
    el.addEventListener("pointerleave", leave);
    return () => {
      cancelAnimationFrame(raf);
      el.removeEventListener("pointerenter", enter);
      el.removeEventListener("pointermove", move);
      el.removeEventListener("pointerleave", leave);
    };
  }, [on]);
  return { card, art, light };
}

type PosterProps = {
  c: Coin;
  /** Seconds left and the whole length of the boost. */
  left: number;
  total: number;
  last?: TapeTrade;
  queued?: number;
  onBuy?: () => void;
  /** Shown inside the boost form: same poster, nothing to click. */
  preview?: boolean;
  /** Our own official coin: marked as official, never as boosted, and it carries its address. */
  house?: boolean;
};

function SpotAddress({ a }: { a: string }) {
  const t = useT();
  const [done, setDone] = useState(false);
  return (
    <button type="button" className="a-spot-ca" aria-label={done ? t("Copied") : t("Copy address")} onClick={() => void navigator.clipboard?.writeText(a).then(() => { setDone(true); setTimeout(() => setDone(false), 1600); })}>
      <code>{a}</code><Ic n={done ? "check" : "copy"} />
    </button>
  );
}

export function SpotPoster({ c, left, total, last, queued = 0, onBuy, preview, house }: PosterProps) {
  const t = useT();
  const now = useNow(1);
  const tint = useTint(c.image);
  const { card, art, light } = usePointerLight(!preview);
  const [bad, setBad] = useState(false);
  // every new trade of this coin lights the poster up once
  const seen = useRef<string | null>(null);
  const [hit, setHit] = useState(0);
  useEffect(() => {
    if (!last) return;
    if (seen.current && seen.current !== last.id) setHit((n) => n + 1);
    seen.current = last.id;
  }, [last]);
  const up = c.change24h >= 0;
  const chg = Math.abs(c.change24h);
  return (
    <article className="a-spot" style={tint} ref={card} data-preview={preview || undefined} data-house={house || undefined}>
      <i className="a-spot-edge" aria-hidden="true" />
      <div className="a-spot-in">
        <span className="a-spot-art" ref={art} aria-hidden="true">
          {c.image && !bad ? <img src={c.image} alt="" decoding="async" onError={() => setBad(true)} /> : <Ic n="coins" />}
        </span>
        <i className="a-spot-shade" aria-hidden="true" />
        <i className="a-spot-light" ref={light} aria-hidden="true" />
        {hit ? <i key={hit} className="a-spot-hit" data-side={last?.isBuy ? "buy" : "sell"} aria-hidden="true" /> : null}

        <div className="a-spot-top">
          {house ? <span className="a-spot-tag"><GoldCheck size={16} />{t("Official CAISSON coin")}</span> : <span className="a-spot-tag"><Ic n="bolt" />{t("Boosted")}</span>}
          {queued ? <span className="a-spot-q">{t("{n} queued", { n: queued })}</span> : null}
          <span className="a-spot-time" data-soon={(!preview && now > 0 && left < 600) || undefined}>
            <svg viewBox="0 0 20 20" aria-hidden="true">
              <circle cx="10" cy="10" r="7.5" />
              <circle cx="10" cy="10" r="7.5" pathLength={1} strokeDasharray={`${Math.max(0, Math.min(1, left / Math.max(1, total)))} 1`} />
            </svg>
            {preview || now ? clock(Math.max(0, left)) : "--:--"}
          </span>
        </div>

        <div className="a-spot-name">
          <h3>{c.name}</h3>
          {preview || house ? null : <OfficialBadge c={c} />}
          <p>
            <QuoteLogo symbol={c.quoteSymbol} />${c.symbol}
            {last ? (
              <span className="a-swap" key={last.id}>
                <i className={last.isBuy ? "a-up-d" : "a-down-d"}>{last.isBuy ? t("Buy") : t("Sell")}</i>
                {quoteAmount(last.quoteAmount, last.coinInfo.quote)}
                <em>{now ? ago(last.timestamp, now) : ""}</em>
              </span>
            ) : c.volume24hUsd > 0 ? <span className="a-swap"><em>{t("24h volume")}</em>{usd(c.volume24hUsd)}</span> : null}
          </p>
          {house && OFFICIAL_COIN ? <SpotAddress a={OFFICIAL_COIN} /> : null}
        </div>

        <div className="a-spot-foot">
          <div className="a-spot-cap">
            <small>{t("Market cap")}</small>
            <Flash value={c.mcapUsd}>{usd(c.mcapUsd)}</Flash>
            <span className={`a-chg ${up ? "a-up-d" : "a-down-d"}`}><Ic n={up ? "up" : "down"} />{chg >= 1000 ? Math.round(chg).toLocaleString("en-US") : chg.toFixed(1)}%</span>
          </div>
          <Spark data={c.spark} draw fill color="var(--c)" />
          {preview ? <span className="a-spot-buy">{t("Buy")}</span> : <button type="button" className="a-spot-buy" onClick={onBuy} aria-label={`${t("Buy")} $${c.symbol}`}>{t("Buy")}</button>}
        </div>
        {preview ? null : <Link href={coinHref(c.address)} className="a-spot-link" aria-label={c.name} />}
      </div>
    </article>
  );
}

function OpenSpot({ n, span = n, price, dense }: { n: number; span?: number; price: string; dense?: boolean }) {
  const t = useT();
  return (
    <article className="a-spot-open" style={{ "--span": span } as CSSProperties}>
      <Ic n="bolt" className="a-spot-bolt" />
      <div>
        <h3>{t("Your coin here")}</h3>
        <p>{n === 1 ? t("One spot is open.") : t("{n} spots are open.", { n })} {t("From {p} OKB, live the moment you pay.", { p: price })}</p>
      </div>
      {dense ? null : <Btn kind="dark" href="/app/boost" arrow>{t("Boost a coin")}</Btn>}
    </article>
  );
}

/** `manage` = on the Boost page itself: shows the queue, leaves out links to where you already are. */
export function Spotlight({ manage }: { manage?: boolean }) {
  const t = useT();
  const now = useNow(1);
  const { data: boosts } = useApi<Boosts>("/boosts", 10000);
  const { data: tape } = useApi<TapeTrade[]>("/trades?limit=24", 8000);
  const { data: stats } = useApi<Stats>("/stats", 15000);
  const [buy, setBuy] = useState<Coin | null>(null);
  const [open, setOpen] = useState(false);
  // same price, same chance: each visit starts with a different slot (on phones only the first poster is fully in view)
  const [turn] = useState(() => Math.floor(Math.random() * 3));
  const live = [0, 1, 2].map((k) => (manage ? k : (k + turn) % 3)).flatMap((s) => boosts?.active.filter((b) => b.slot === s && b.coinInfo && (!now || Number(b.end) > now)).slice(0, 1) ?? []);
  const free = 3 - live.length;
  // our own coin: a place of its own beside the paid slots, on the Board only, until its time is up
  const wanted = !manage && OFFICIAL_COIN && OFFICIAL_SPOT_UNTIL && (!now || now < OFFICIAL_SPOT_UNTIL);
  const { data: ours } = useApi<CoinDetail>(wanted ? `/coins/${OFFICIAL_COIN!.toLowerCase()}` : null, 8000);
  const house = wanted && ours?.coin && !live.some((b) => b.coin.toLowerCase() === OFFICIAL_COIN!.toLowerCase()) ? ours.coin : null;
  const cheapest = boosts?.plans.filter((p) => p.price !== "0").map((p) => units(p.price, 18)).sort((a, b) => a - b)[0] ?? 0.1;
  return (
    <>
      <section className="a-spotsec" aria-label={t("Spotlight")}>
        {manage ? null : (
          <div className="a-spothead">
            <h2 className="a-h2">{t("Spotlight")}</h2>
            <span>{house ? t("Our official coin and paid boosts") : t("Boosted coins, paid placement")}</span>
            <Btn size="s" icon="bolt" href="/app/boost">{t("Boost a coin")}</Btn>
          </div>
        )}
        <div className="a-spots" data-none={(boosts && live.length === 0 && !house) || undefined} data-four={(house && live.length > 1) || undefined}>
          {!boosts ? [0, 1, 2].map((k) => <Sk key={k} h={248} r={24} />) : null}
          {boosts && house ? (
            <SpotPoster
              house
              c={house}
              left={OFFICIAL_SPOT_UNTIL - now}
              total={OFFICIAL_SPOT_SECONDS}
              last={tape?.find((x) => x.coin.toLowerCase() === house.address.toLowerCase())}
              onBuy={() => { setBuy(house); setOpen(true); }}
            />
          ) : null}
          {live.map((b) => (
            <SpotPoster
              key={b.id}
              c={b.coinInfo!}
              left={Number(b.end) - now}
              total={Number(b.end) - Number(b.start)}
              last={tape?.find((x) => x.coin.toLowerCase() === b.coin.toLowerCase())}
              queued={manage ? boosts!.queued.filter((q) => q.slot === b.slot).length : 0}
              onBuy={() => { setBuy(b.coinInfo!); setOpen(true); }}
            />
          ))}
          {boosts && free > 0 ? <OpenSpot n={free} span={house ? Math.max(1, 2 - live.length) : free} price={String(cheapest)} dense={manage} /> : null}
        </div>
      </section>
      <Modal open={open} onClose={() => setOpen(false)} title={buy ? `${buy.name} · $${buy.symbol}` : ""}>
        {buy ? <div style={{ margin: "0 -16px -16px" }}><Ticket c={buy} okbUsd={stats?.okbUsd ?? 0} /></div> : null}
      </Modal>
    </>
  );
}
