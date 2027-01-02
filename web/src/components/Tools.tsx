"use client";
import { useEffect, useRef, useState, type CSSProperties } from "react";
import { Icon } from "./Icons";
import { T, TH } from "./Lang";
import { NetMarks } from "./NetMarks";
import { LiveBlock, OkbUsd, okbOr, useLive } from "./Live";
import { TAB_EVENT } from "./Nav";

const ORDER = ["trade", "scan", "creators", "boost"] as const;
type Tab = (typeof ORDER)[number];
const isTab = (k: unknown): k is Tab => ORDER.includes(k as Tab);
const i = (n: number) => ({ "--i": n }) as CSSProperties;

/** 6. Tools: four tabs, one app window. The tabs advance by themselves until the visitor picks one. */
export function Tools() {
  const [cur, setCur] = useState<Tab>("trade");
  const [auto, setAuto] = useState(false);
  const [hover, setHover] = useState(false);
  const [off, setOff] = useState(true);
  const winRef = useRef<HTMLDivElement>(null);
  const tabRefs = useRef<Record<string, HTMLButtonElement | null>>({});

  const pick = (k: Tab, user: boolean) => {
    setCur(k);
    if (user) setAuto(false);
  };

  useEffect(() => {
    const on = (e: Event) => {
      const k = (e as CustomEvent).detail;
      if (isTab(k)) pick(k, true);
    };
    window.addEventListener(TAB_EVENT, on);
    if (!window.matchMedia("(prefers-reduced-motion: reduce)").matches) setAuto(true);
    const win = winRef.current;
    let io: IntersectionObserver | undefined;
    if (win && "IntersectionObserver" in window) {
      io = new IntersectionObserver((es) => setOff(!es[0].isIntersecting), { threshold: 0.3 });
      io.observe(win);
    } else setOff(false);
    return () => { window.removeEventListener(TAB_EVENT, on); io?.disconnect(); };
  }, []);

  const fine = typeof window !== "undefined" && window.matchMedia("(hover: hover) and (pointer: fine)").matches;
  const label: Record<Tab, "nav.trade" | "nav.scan" | "nav.creators" | "nav.boost"> = { trade: "nav.trade", scan: "nav.scan", creators: "nav.creators", boost: "nav.boost" };
  const cap: Record<Tab, "s6.trade" | "s6.scan" | "s6.creators" | "s6.boost"> = { trade: "s6.trade", scan: "s6.scan", creators: "s6.creators", boost: "s6.boost" };

  return (
    <section className="tools" id="tools">
      <h2 className="rv"><TH k="s6.h" /></h2>
      <div
        className="tabs rv" id="tabs" role="tablist" aria-label="Tools" style={i(1)}
        data-auto={auto ? "" : undefined} data-hold={hover || off ? "" : undefined}
        onAnimationEnd={(e) => {
          if (e.animationName !== "fill" || !auto) return;
          setCur((c) => ORDER[(ORDER.indexOf(c) + 1) % ORDER.length]);
        }}
      >
        {ORDER.map((k, n) => (
          <button
            key={k} ref={(el) => { tabRefs.current[k] = el; }}
            className="tab" type="button" role="tab" id={`tab-${k}`} aria-controls={`pane-${k}`}
            aria-selected={cur === k} tabIndex={cur === k ? 0 : -1}
            onClick={() => pick(k, true)}
            onKeyDown={(e) => {
              const step = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
              if (!step) return;
              e.preventDefault();
              const nk = ORDER[(n + step + ORDER.length) % ORDER.length];
              pick(nk, true);
              tabRefs.current[nk]?.focus();
            }}
          >
            <i /><b><T k={label[k]} /></b><span><T k={cap[k]} /></span>
          </button>
        ))}
      </div>
      <div className="tab-cap" aria-hidden="true">
        {ORDER.map((k) => <p key={k} data-on={cur === k ? "" : undefined}><T k={cap[k]} /></p>)}
      </div>

      <div
        className="win rv" id="win" data-pane={cur} style={i(2)} ref={winRef}
        onPointerEnter={fine ? () => setHover(true) : undefined}
        onPointerLeave={fine ? () => setHover(false) : undefined}
      >
        <div className="win-bar">
          <img src="/assets/logos/caisson-mark.svg" alt="" /><b>CAISSON</b>
          <div className="win-nav" aria-hidden="true">
            {["Board", "Explore", "Launch", "Trade", "Scan", "Creator Center", "Leaderboard", "Portfolio"].map((s) => (
              <span key={s} data-k={s === "Leaderboard" ? "leader" : s.toLowerCase()}>{s}</span>
            ))}
          </div>
          <div className="win-r">
            <span className="example"><T k="ex" /></span>
            <span className="net"><img src="/assets/logos/xlayer.png" alt="X Layer" /><span><LiveBlock /></span></span>
            <span className="wal"><img src="/assets/logos/rabby.svg" alt="" />0x71…c4E2</span>
          </div>
        </div>
        <div className="panes">
          <TradePane on={cur === "trade"} />
          <ScanPane on={cur === "scan"} />
          <HubPane on={cur === "creators"} />
          <BoostPane on={cur === "boost"} />
        </div>
      </div>
    </section>
  );
}

const paneProps = (k: Tab, on: boolean) => ({ id: `pane-${k}`, role: "tabpanel", "aria-labelledby": `tab-${k}`, "data-pane": k, "data-on": on ? "" : undefined });

type Candle = { o: number; c: number; h: number; l: number; v: number };
const N = 64, W = 960, H = 330, TOP = 18, BOT = 34, END = 4521, START = END / 1.124;

/** Same seed on server and browser, so the first drawing matches exactly. */
function seeded() {
  let seed = 20261228;
  const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
  const walk = [0];
  for (let n = 1; n <= N; n++) walk.push(walk[n - 1] + (rnd() - 0.5) * 2);
  const cs: Candle[] = [];
  let prev = START;
  for (let n = 1; n <= N; n++) {
    const close = START + (END - START) * (n / N) + (walk[n] - walk[N] * (n / N)) * 62;
    cs.push({ o: prev, c: close, h: Math.max(prev, close) + rnd() * 46, l: Math.min(prev, close) - rnd() * 46, v: 0.25 + rnd() * 0.75 });
    prev = close;
  }
  return { cs, rnd };
}

function TradePane({ on }: { on: boolean }) {
  const { okb } = useLive();
  const seed = useRef<ReturnType<typeof seeded> | null>(null);
  if (!seed.current) seed.current = seeded();
  const [cs, setCs] = useState<Candle[]>(seed.current.cs);
  const svgRef = useRef<SVGSVGElement>(null);
  const [seen, setSeen] = useState(false);

  useEffect(() => {
    const el = svgRef.current;
    if (!el || !("IntersectionObserver" in window)) return;
    const io = new IntersectionObserver((es) => setSeen(es[0].isIntersecting), { threshold: 0.2 });
    io.observe(el);
    return () => io.disconnect();
  }, []);

  useEffect(() => {
    if (!on || !seen || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const rnd = seed.current!.rnd;
    const t = setInterval(() => {
      if (document.hidden) return;
      setCs((old) => {
        const k = { ...old[N - 1] };
        const p = Math.min(END * 1.03, Math.max(END * 0.975, k.c * (1 + (rnd() - 0.48) * 0.006)));
        k.c = p; if (p > k.h) k.h = p; if (p < k.l) k.l = p;
        return [...old.slice(0, N - 1), k];
      });
    }, 1700); // numbers change in place, no tween: they update too often to animate
    return () => clearInterval(t);
  }, [on, seen]);

  let min = Infinity, max = -Infinity;
  cs.forEach((k) => { if (k.l < min) min = k.l; if (k.h > max) max = k.h; });
  const step = W / N, bw = step * 0.62, y = (p: number) => TOP + ((max - p) / (max - min)) * (H - TOP - BOT - 46);
  const last = cs[N - 1].c, usdp = last / 1e8;
  const fmt = (n: number) => Math.round(n).toLocaleString("en-US");

  return (
    <div className="pane p-trade" {...paneProps("trade", on)}>
      <div className="t-main">
        <div className="t-head">
          <img src="/assets/coins/koi.jpg" alt="" />
          <div><b>KOI <small>/ OKB</small></b><span>0x8f3a…51c2</span></div>
          <div className="t-price"><b>${usdp.toFixed(8)}</b><em>+{((last / START - 1) * 100).toFixed(1)}%</em></div>
          <dl className="t-stats">
            <div><dt>Market cap</dt><dd>${((usdp * 1e9) / 1000).toFixed(1)}K</dd></div>
            <div><dt>24h volume</dt><dd>$48.2K</dd></div>
            <div><dt>Holders</dt><dd>312</dd></div>
            <div><dt>Tax</dt><dd>3%</dd></div>
          </dl>
        </div>
        <div className="t-chart">
          <svg ref={svgRef} viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" aria-hidden="true">
            {[1, 2, 3].map((g) => <line key={g} x1="0" x2={W} y1={(g * H) / 4} y2={(g * H) / 4} stroke="rgba(236,221,211,.07)" vectorEffect="non-scaling-stroke" />)}
            {cs.map((k, j) => {
              const col = k.c >= k.o ? "#C8F24C" : "#EE7328", x = j * step + (step - bw) / 2, cx = j * step + step / 2;
              const top = y(Math.max(k.o, k.c)), bh = Math.max(1.5, Math.abs(y(k.o) - y(k.c))), vh = k.v * 40;
              return (
                <g key={j}>
                  <line x1={cx} x2={cx} y1={y(k.h)} y2={y(k.l)} stroke={col} strokeWidth="1.2" vectorEffect="non-scaling-stroke" />
                  <rect x={x.toFixed(1)} y={top.toFixed(1)} width={bw.toFixed(1)} height={bh.toFixed(1)} rx="1.5" fill={col} />
                  <rect x={x.toFixed(1)} y={(H - 6 - vh).toFixed(1)} width={bw.toFixed(1)} height={vh.toFixed(1)} rx="1.5" fill={col} opacity=".22" />
                </g>
              );
            })}
            <line x1="0" x2={W} y1={y(last).toFixed(1)} y2={y(last).toFixed(1)} stroke="#C8F24C" strokeDasharray="3 6" opacity=".55" vectorEffect="non-scaling-stroke" />
          </svg>
          <ul className="tf"><li>1m</li><li>5m</li><li className="on">15m</li><li>1h</li><li>4h</li><li>1d</li></ul>
        </div>
      </div>
      <aside className="t-box">
        <div className="bs"><span className="on">Buy</span><span>Sell</span></div>
        <div className="pw"><small>Pay with</small><span className="on"><img src="/assets/logos/okb.png" alt="" />OKB</span><span><NetMarks />Other network</span></div>
        <div className="amt"><small>You pay</small><b>0.50</b><span><img src="/assets/logos/okb.png" alt="" />OKB</span></div>
        <ul className="quick"><li>0.1</li><li className="on">0.5</li><li>1</li><li>Max</li></ul>
        <div className="amt"><small>You get</small><b>≈ {fmt(Math.round((0.5 * okbOr(okb) * 0.97) / usdp / 10) * 10)}</b><span><img src="/assets/coins/koi.jpg" alt="" />KOI</span></div>
        <dl className="lines">
          <div><dt>Coin tax</dt><dd>3%</dd></div>
          <div><dt>CAISSON fee</dt><dd className="z">0%</dd></div>
          <div><dt>Route</dt><dd>Uniswap v4</dd></div>
        </dl>
        <div className="go">Buy KOI</div>
      </aside>
    </div>
  );
}

const CHECKS: [string, string, string, string][] = [
  ["pass", "Pass", "Contract code", "Known CAISSON code"],
  ["pass", "Pass", "Supply", "Fixed, no mint"],
  ["pass", "Pass", "Liquidity", "Locked on Uniswap v4"],
  ["check", "Check", "Same ticker", "2 other tokens use KOI"],
  ["unk", "Unknown", "Source on Sourcify", "Not found"],
  ["pass", "Pass", "Owner controls", "No owner, no pause, no blacklist"],
  ["pass", "Pass", "Tax", "3% fixed"],
  ["info", "Info", "Top 10 holders", "31.4%"],
];

function ScanPane({ on }: { on: boolean }) {
  return (
    <div className="pane p-scan" {...paneProps("scan", on)}>
      <div className="s-top">
        <div className="s-in"><Icon id="i-search" /><span>0x8f3a41d27c09be5a6f1e3b7d90c2a4e8f6b151c2</span><b>Scan</b></div>
        <div className="s-coin"><img src="/assets/coins/koi.jpg" alt="" /><b>KOI</b></div>
        <ul className="s-sum">
          <li><b>5</b><span className="tag tag-pass">Pass</span></li>
          <li><b>1</b><span className="tag tag-check">Check</span></li>
          <li><b>1</b><span className="tag tag-unk">Unknown</span></li>
        </ul>
      </div>
      <ul className="checks">
        {CHECKS.map(([cls, tag, what, note]) => (
          <li key={what}><span className={`tag tag-${cls}`}>{tag}</span><b>{what}</b><span>{note}</span></li>
        ))}
      </ul>
    </div>
  );
}

function HubPane({ on }: { on: boolean }) {
  return (
    <div className="pane p-hub" {...paneProps("creators", on)}>
      <div className="h-claim">
        <small>Unclaimed creator fees · KOI</small>
        <div className="h-num">2.4180<img src="/assets/logos/okb.png" alt="" /><span>OKB</span></div>
        <div className="h-usd"><OkbUsd amount={2.418} /></div>
        <div className="go">Claim to wallet</div>
        <dl className="h-stats">
          <div><dt>24h volume</dt><dd>$48.2K</dd></div>
          <div><dt>Trades</dt><dd>1,284</dd></div>
          <div><dt>Holders</dt><dd>312</dd></div>
        </dl>
      </div>
      <div className="h-side">
        <figure className="promo">
          <div className="promo-top"><img src="/assets/coins/koi.jpg" alt="" /><div><b>KOI</b><span>Koi · on X Layer</span></div></div>
          <div className="promo-num"><small>Market cap</small>$45.2K</div>
          <div className="promo-foot"><img src="/assets/logos/caisson-mark.svg" alt="" />Launched on CAISSON</div>
        </figure>
        <div className="embed"><span>&lt;iframe src=&quot;/embed/0x8f3a…51c2&quot;&gt;</span><b>Copy</b></div>
      </div>
    </div>
  );
}

const two = (n: number) => (n < 10 ? "0" : "") + n;
const clock = (s: number) => `${two(Math.floor(s / 3600))}:${two(Math.floor((s % 3600) / 60))}:${two(s % 60)}`;
const SLOTS = [18764, 2470];

function BoostPane({ on }: { on: boolean }) {
  const [left, setLeft] = useState(SLOTS);
  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const t = setInterval(() => {
      if (!document.hidden) setLeft((l) => l.map((s, n) => (s > 0 ? s - 1 : SLOTS[n])));
    }, 1000);
    return () => clearInterval(t);
  }, []);
  return (
    <div className="pane p-boost" {...paneProps("boost", on)}>
      <div className="b-slots">
        <small>Top of the board · 3 slots</small>
        <ul>
          <li><img src="/assets/coins/tide.jpg" alt="" /><b>TIDE<span>Slot 1</span></b><em>{clock(left[0])}</em><span className="tag tag-pass">Boosted</span><i style={{ "--w": "87%" } as CSSProperties} /></li>
          <li><img src="/assets/coins/tora.jpg" alt="" /><b>TORA<span>Slot 2</span></b><em>{clock(left[1])}</em><span className="tag tag-pass">Boosted</span><i style={{ "--w": "69%" } as CSSProperties} /></li>
          <li><span className="slot"><Icon id="i-plus" /></span><b>Your coin here<span>From 0.1 OKB</span></b><em /><span className="tag tag-info">Open</span></li>
        </ul>
      </div>
      <div className="b-packs">
        <small>Boost KOI</small>
        <ul>
          <li><b>1 hour</b><span>0.1<img src="/assets/logos/okb.png" alt="" /></span></li>
          <li className="on"><b>6 hours</b><span>0.4<img src="/assets/logos/okb.png" alt="" /></span></li>
          <li><b>24 hours</b><span>1<img src="/assets/logos/okb.png" alt="" /></span></li>
        </ul>
        <p>Paid once in OKB. Your coin shows a Boosted label while it runs.</p>
        <div className="go">Boost KOI</div>
      </div>
    </div>
  );
}
