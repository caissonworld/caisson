"use client";
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import type { TapeItem } from "@/lib/tape";
import { Icon } from "./Icons";
import { T, useLang } from "./Lang";
import { tr } from "@/lib/i18n";
import { QuoteImg } from "./QuoteImg";

const STOPS = [1, 2, 3, 5, 7.5, 10, 15, 20, 30, 50, 75, 100, 150, 200, 300, 500, 750, 1000];
const fmt = (n: number) => Math.round(n).toLocaleString("en-US");
const usd = (n: number) => "$" + fmt(n);
const short = (n: number) => (n >= 10000 ? "$" + String(Math.round(n / 100) / 10) + "K" : usd(n));
const d = (ms: number) => ({ "--d": `${ms}ms` }) as CSSProperties;
type CoinType = "standard" | "dividend";

/** Radio group with a roving tab stop: arrows move the choice, as in a native radio set. */
function Pick<V extends string | number>({ id, labelledBy, value, options, onChange }: {
  id: string; labelledBy: string; value: V; options: { v: V; label: ReactNode }[]; onChange: (v: V) => void;
}) {
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  return (
    <div className="pick" id={id} role="radiogroup" aria-labelledby={labelledBy}>
      {options.map((o, i) => (
        <button
          key={String(o.v)}
          ref={(el) => { refs.current[i] = el; }}
          type="button"
          role="radio"
          aria-checked={o.v === value}
          tabIndex={o.v === value ? 0 : -1}
          onClick={() => onChange(o.v)}
          onKeyDown={(e) => {
            const step = e.key === "ArrowRight" || e.key === "ArrowDown" ? 1 : e.key === "ArrowLeft" || e.key === "ArrowUp" ? -1 : 0;
            if (!step) return;
            e.preventDefault();
            const n = (i + step + options.length) % options.length;
            onChange(options[n].v);
            refs.current[n]?.focus();
          }}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

/** 3. Earn: open floor, no box. The number is the headline; the tape shows trades paying their creators. */
export function Earn({ tape, live, stock, meme }: { tape: TapeItem[]; live: boolean; stock?: string; meme?: string }) {
  const [i, setI] = useState(9);
  const [tax, setTax] = useState(3);
  const [type, setType] = useState<CoinType>("standard");
  const vol = STOPS[i] * 1000;
  const total = (vol * tax) / 100;
  // CAISSON's share for coins launched now, read from the launcher contract through our indexer (null until it answers)
  const { lang } = useLang();
  const [bps, setBps] = useState<number | null>(null);
  useEffect(() => {
    let alive = true;
    fetch("/api/x/terms").then((r) => r.json()).then((j: { platformShareBps?: number }) => { if (alive && typeof j.platformShareBps === "number") setBps(j.platformShareBps); }).catch(() => {});
    return () => { alive = false; };
  }, []);
  const ours = (bps ?? 0) / 10000;
  const pct = (x: number) => `${Math.round(x * 1000) / 10}%`;
  const split = type === "standard" ? { c: 1, h: 0, b: 0 } : { c: 0.3, h: 0.5, b: 0.2 };
  const part = { c: split.c * (1 - ours), h: split.h * (1 - ours), b: split.b * (1 - ours) };
  const p = { "--p": `calc(13px + (100% - 26px) * ${i / (STOPS.length - 1)})` } as CSSProperties;

  return (
    <section className="earn" id="earn">
      <div className="earn-in">
        <div className="earn-head rv">
          <h2><T k="s3.h" /></h2>
          <p className="lede"><T k={meme ? "s3.ledeM" : stock ? "s3.ledeS" : "s3.lede"} /></p>
        </div>
        <div className="earn-out rv" style={d(120)}>
          <output className="earn-num" htmlFor="vol">{usd(total)}</output>
          <div className="earn-sub">
            <span className="per"><T k="s3.per" /></span>
            <span className="coins"><img src="/assets/logos/okb.png" alt="OKB" /><img src="/assets/logos/usdc.svg" alt="USDC" />{stock && <QuoteImg symbol={stock} />}{meme && <QuoteImg symbol={meme} />}</span>
            <span><T k={meme ? "s3.paidM" : stock ? "s3.paidS" : "s3.paid"} /></span>
            <span className="example"><T k="ex" /></span>
          </div>
        </div>
        <div className="ctl rv" style={d(200)}>
          <div className="ctl-vol">
            <div className="ctl-row"><label htmlFor="vol"><T k="s3.vol" /></label><output htmlFor="vol">{usd(vol)}</output></div>
            <input className="range" id="vol" type="range" min={0} max={STOPS.length - 1} step={1} value={i} aria-valuetext={usd(vol)} style={p} onChange={(e) => setI(+e.target.value)} />
          </div>
          <div className="ctl-tax">
            <div className="ctl-row"><span id="taxLab"><T k="s3.tax" /></span><output>{tax}%</output></div>
            <Pick id="taxPick" labelledBy="taxLab" value={tax} onChange={setTax} options={[1, 2, 3, 4, 5].map((n) => ({ v: n, label: `${n}%` }))} />
          </div>
          <div className="ctl-type">
            <div className="ctl-row"><span id="typeLab"><T k="s3.type" /></span></div>
            <Pick<CoinType> id="typePick" labelledBy="typeLab" value={type} onChange={setType} options={[{ v: "standard", label: <T k="s3.std" /> }, { v: "dividend", label: <T k="s3.div" /> }]} />
          </div>
        </div>
        <div className="split rv" id="split" data-type={type} style={d(260)}>
          <div className="bar">
            <i className="b-c"><span><em><T k="s3.creator" /></em><b>{short(total * part.c)}</b></span></i>
            <i className="b-h"><span><em><T k="s3.holders" /></em><b>{short(total * part.h)}</b></span></i>
            <i className="b-b"><span><em><T k="s3.burn" /></em><b>{short(total * part.b)}</b></span></i>
          </div>
          <div className="split-note">
            <p hidden={type !== "standard"}>{ours > 0 ? tr(lang, "s3.n.stdx").replace("{p}", pct(1 - ours)) : <T k="s3.n.std" />}</p>
            <p hidden={type !== "dividend"}><T k={ours > 0 ? "s3.n.divx" : "s3.n.div"} /></p>
            <p className="zero"><span><T k="s3.zero" /></span><b>{bps === null ? "…" : pct(ours)}</b></p>
          </div>
        </div>
      </div>
      <Tape items={tape} live={live} />
    </section>
  );
}

/** Full-bleed tape. Live trades from our indexer when it answers, otherwise the example set. */
function Tape({ items, live }: { items: TapeItem[]; live: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  const [run, setRun] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el || window.matchMedia("(prefers-reduced-motion: reduce)").matches || !("IntersectionObserver" in window)) return;
    const io = new IntersectionObserver((es) => setRun(es[0].isIntersecting));
    io.observe(el);
    return () => io.disconnect();
  }, []);
  // a short list is repeated so the band is always wider than the screen
  const row: TapeItem[] = [];
  while (items.length && row.length < 10) row.push(...items);
  const list = (copy: number) => (
    <ul>
      {row.map((t, n) => (
        <li key={`${copy}-${n}`}>
          {t.img ? <img src={t.img} alt="" /> : <span className="coin-ph" />}
          <b>{t.sym}</b>
          <span className={t.buy ? "buy" : "sell"}><T k={t.buy ? "tape.buy" : "tape.sell"} /></span>
          <span className="q">{t.amt}<QuoteImg symbol={t.quote} /></span>
          <Icon id="i-arrow" />
          <em className="q">+{t.fee}<QuoteImg symbol={t.quote} /></em>
          <small><T k={live ? "tape.tax" : "tape.to"} /></small>
        </li>
      ))}
    </ul>
  );
  return (
    <div className="tape-wrap">
      {live ? null : <span className="example"><T k="ex" /></span>}
      <div className="tape" id="tape" ref={ref} aria-hidden="true" data-run={run ? "" : undefined}>
        <div className="tape-track">{list(0)}{list(1)}</div>
      </div>
    </div>
  );
}
