"use client";
import { useEffect, useRef, type CSSProperties, type RefObject } from "react";
import { Icon } from "./Icons";
import { T, TH } from "./Lang";
import { NetMarks } from "./NetMarks";
import { QuoteImg } from "./QuoteImg";
import Link from "next/link";
import type { OpenPair } from "@/lib/data";

type Trade = { at: number; buy: boolean; amt: string; who: string; fee: string; mcap: string; pct: string; hold: number };
const TRADES: Trade[] = [
  { at: 1200, buy: true, amt: "0.50", who: "0x3c…9a1f", fee: "0.0150", mcap: "$3.4K", pct: "+13.3%", hold: 2 },
  { at: 2200, buy: true, amt: "0.12", who: "0xb7…02de", fee: "0.0186", mcap: "$3.5K", pct: "+16.7%", hold: 3 },
  { at: 3100, buy: false, amt: "0.08", who: "0x3c…9a1f", fee: "0.0210", mcap: "$3.4K", pct: "+13.3%", hold: 3 },
  { at: 4000, buy: true, amt: "1.00", who: "0x5e…77c0", fee: "0.0510", mcap: "$4.3K", pct: "+43.3%", hold: 4 },
  { at: 4900, buy: true, amt: "0.25", who: "0xd1…4b63", fee: "0.0585", mcap: "$4.5K", pct: "+50.0%", hold: 5 },
];
const CANCEL = Symbol("cancel");
const sleep = (ms: number) => new Promise<void>((ok) => setTimeout(ok, ms));
const v = (n: number) => ({ "--i": n }) as CSSProperties;

/** 2. Launch: the phone fills the form by itself, launches, then the coin goes live and trades come in. */
export function Launch({ stocks, memes }: { stocks: OpenPair[]; memes: OpenPair[] }) {
  const root = useRef<HTMLElement>(null);

  useEffect(() => {
    const sec = root.current;
    if (!sec) return;
    const $ = <E extends Element>(s: string) => sec.querySelector<E>(s)!;
    const phone = $<HTMLElement>("#phone"), stage = $<HTMLElement>("#stage");
    const nameI = $<HTMLElement>('[data-f="name"] i'), tickI = $<HTMLElement>('[data-f="tick"] i'), taxV = $<HTMLElement>('[data-f="taxv"]');
    const c = (k: string) => $<HTMLElement>(`[data-c="${k}"]`);
    const tape = $<HTMLUListElement>(".c-tape");
    const hot = (k: string, on: boolean) => sec.querySelector(`[data-chip="${k}"]`)?.classList.toggle("hot", on);
    let run = 0;

    const clearForm = () => {
      phone.classList.remove("s-img", "s-pair", "s-mcap", "s-anti", "s-press", "s-wait");
      phone.removeAttribute("data-tax");
      nameI.textContent = ""; tickI.textContent = ""; taxV.textContent = "0%";
      sec.querySelectorAll(".inp").forEach((el) => el.classList.remove("typing"));
    };
    const clearCoin = () => {
      tape.replaceChildren();
      c("fee").textContent = "0.0000"; c("mcap").textContent = "$3.0K"; c("pct").textContent = "+0.0%"; c("hold").textContent = "1";
    };
    const trade = (t: Trade) => {
      const li = document.createElement("li");
      if (!t.buy) li.className = "sell";
      const b = document.createElement("b"); b.textContent = t.buy ? "Buy" : "Sell";
      const a = document.createElement("span"); a.textContent = t.amt + " OKB";
      const w = document.createElement("span"); w.textContent = t.who;
      li.append(b, a, w);
      tape.insertBefore(li, tape.firstChild);
      while (tape.children.length > 4) tape.lastChild?.remove();
      c("fee").textContent = t.fee; c("mcap").textContent = t.mcap; c("pct").textContent = t.pct; c("hold").textContent = String(t.hold);
    };
    const finalState = () => {
      clearForm(); clearCoin();
      phone.classList.add("s-img", "s-pair", "s-mcap", "s-anti"); phone.dataset.tax = "3";
      nameI.textContent = "Koi"; tickI.textContent = "KOI"; taxV.textContent = "3%";
      phone.setAttribute("data-live", ""); TRADES.forEach(trade);
      hot("pair", false); hot("uni", true); hot("xl", true);
    };

    const play = async (id: number) => {
      const wait = async (ms: number) => { await sleep(ms); if (id !== run) throw CANCEL; };
      const type = async (el: HTMLElement, text: string) => {
        el.parentElement?.classList.add("typing");
        for (let i = 1; i <= text.length; i++) { await wait(95); el.textContent = text.slice(0, i); }
        await wait(260); el.parentElement?.classList.remove("typing");
      };
      try {
        for (;;) {
          clearForm(); hot("pair", false); hot("uni", false); hot("xl", false); // empty form again, while still hidden
          await wait(40);
          phone.removeAttribute("data-live");
          await wait(520); clearCoin();
          await wait(400);
          phone.classList.add("s-img"); await wait(520);
          await type(nameI, "Koi");
          await type(tickI, "KOI");
          hot("pair", true); phone.classList.add("s-pair"); await wait(560);
          phone.classList.add("s-mcap"); await wait(560);
          for (let t = 1; t <= 3; t++) { phone.dataset.tax = String(t); taxV.textContent = t + "%"; await wait(230); }
          await wait(380);
          phone.classList.add("s-anti"); await wait(640);
          hot("pair", false);
          phone.classList.add("s-press"); await wait(160);
          phone.classList.remove("s-press"); phone.classList.add("s-wait"); await wait(950);
          phone.setAttribute("data-live", ""); hot("uni", true); hot("xl", true);
          let at = 0;
          for (const t of TRADES) { await wait(t.at - at); at = t.at; trade(t); }
          await wait(3400);
        }
      } catch (e) {
        if (e !== CANCEL) throw e;
      }
    };

    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reduce || !("IntersectionObserver" in window)) { finalState(); return; }
    const io = new IntersectionObserver((es) => {
      run++;
      if (es[0].isIntersecting) play(run);
    }, { threshold: 0.2 });
    io.observe(stage);
    return () => { io.disconnect(); run++; };
  }, []);

  return <LaunchMarkup root={root} stocks={stocks} memes={memes} />;
}

const price = (n: number) => "$" + (n >= 100 ? Math.round(n).toLocaleString("en-US") : n >= 1 ? n.toFixed(2) : n.toPrecision(3));

/** The stocks and meme coins a coin can be priced in today; each one opens the launch form with that pair already chosen. */
function Pairs({ stocks, memes }: { stocks: OpenPair[]; memes: OpenPair[] }) {
  return (
    <div className="stockp rv" style={v(2)}>
      {memes.length > 0 && <><p><T k="s2.memes" /></p><PairList pairs={memes} meme /></>}
      {stocks.length > 0 && <><p><T k="s2.stocks" /></p><PairList pairs={stocks} /></>}
    </div>
  );
}
function PairList({ pairs, meme }: { pairs: OpenPair[]; meme?: boolean }) {
  return (
      <ul>
        {pairs.map((s) => (
          <li key={s.address}>
            <Link href={`/app/launch?pair=${s.address}`} prefetch={false}>
              <QuoteImg symbol={s.symbol} />
              <span><b>{meme ? s.symbol : s.name}</b><small>{price(s.usd)}</small></span>
            </Link>
          </li>
        ))}
      </ul>
  );
}

function LaunchMarkup({ root, stocks, memes }: { root: RefObject<HTMLElement | null>; stocks: OpenPair[]; memes: OpenPair[] }) {
  return (
    <section className="slab launch" id="launch" ref={root}>
      <div className="launch-copy">
        <div className="rv">
          <h2><TH k="s2.h" /></h2>
          <p className="lede"><T k="s2.lede" /></p>
        </div>
        <ul className="touch rv" style={v(1)}>
          <li data-chip="pair"><img src="/assets/logos/okb.png" alt="" /><img src="/assets/logos/usdc.svg" alt="" />{stocks[0] && <QuoteImg symbol={stocks[0].symbol} />}{memes[0] && <QuoteImg symbol={memes[0].symbol} />}<span><T k={memes.length ? "s2.c1m" : stocks.length ? "s2.c1s" : "s2.c1"} /></span></li>
          <li data-chip="uni"><img className="g" src="/assets/logos/uniswap.svg" alt="" /><span><T k="s2.c2" /></span></li>
          <li data-chip="xl"><img src="/assets/logos/xlayer.png" alt="" /><span><T k="s2.c3" /></span></li>
          <li><NetMarks /><span><T k="s2.c4" /></span></li>
        </ul>
        {stocks.length + memes.length > 0 && <Pairs stocks={stocks} memes={memes} />}
        <dl className="facts3 rv" style={v(3)}>
          <div><dt>1</dt><dd><T k="s2.f1" /></dd></div>
          <div><dt>$0</dt><dd><T k="s2.f2" /></dd></div>
          <div><dt>≈$0.001</dt><dd><T k="s2.f3" /></dd></div>
        </dl>
      </div>
      <div className="stage" id="stage">
        <div className="stand" />
        <span className="example"><T k="ex" /></span>
        <div className="phone-wrap" aria-hidden="true">
          <div className="phone" id="phone">
            <div className="screen">
              <div className="island" />
              <div className="sbar">
                <span>9:41</span>
                <svg viewBox="0 0 24 12"><rect x=".7" y=".7" width="20" height="10.6" rx="3" fill="none" stroke="currentColor" strokeWidth="1.2" opacity=".5" /><rect x="2.4" y="2.4" width="14" height="7.2" rx="1.6" fill="currentColor" /><rect x="21.8" y="4" width="1.6" height="4" rx=".8" fill="currentColor" opacity=".5" /></svg>
              </div>
              <FormView stock={stocks[0]} />
              <CoinView />
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}

function FormView({ stock }: { stock?: OpenPair }) {
  return (
    <div className="view view-form">
      <div className="abar"><img src="/assets/logos/caisson-mark.svg" alt="" /><span>Launch</span><span className="wal"><img src="/assets/logos/rabby.svg" alt="" />0x71…c4E2</span></div>
      <div className="f-id">
        <div className="f-img"><Icon id="i-plus" /><img src="/assets/coins/koi.jpg" alt="" /></div>
        <div className="f-names">
          <div className="inp" data-f="name"><small>Name</small><i /><u /></div>
          <div className="inp" data-f="tick"><small>Ticker</small><i /><u /></div>
        </div>
      </div>
      <div className="f-row"><span>Pair</span><div className={stock ? "seg seg-pair three" : "seg seg-pair"}><b /><span><img src="/assets/logos/okb.png" alt="" />OKB</span><span><img src="/assets/logos/usdc.svg" alt="" />USDC</span>{stock && <span><QuoteImg symbol={stock.symbol} />{stock.name}</span>}</div></div>
      <div className="f-row"><span>Start market cap</span><div className="seg seg-mcap"><b /><span>≈ $3K</span><span>≈ $5K</span></div></div>
      <div className="f-row"><span>Type</span><div className="seg seg-type"><b /><span>Standard</span><span>Dividend</span></div></div>
      <div className="f-row"><span>Trade tax</span><div className="tax"><b>1</b><b>2</b><b>3</b><b>4</b><b>5</b><em>%</em></div></div>
      <div className="f-note"><span>You earn</span><span><b data-f="taxv">0%</b> of every trade</span></div>
      <div className="f-row"><span>Anti-sniper</span><div className="tog"><i /></div></div>
      <div className="f-sum">1B supply · liquidity locked forever</div>
      <div className="f-btn"><span>Launch coin</span><span>Confirm in wallet…</span></div>
      <div className="f-free">Free to launch · gas ≈ $0.001</div>
    </div>
  );
}

const LINE = "M0,104 L60,104 L65,81 L131,81 L136,75 L196,75 L201,81 L260,81 L265,29.5 L325,29.5 L330,18";

function CoinView() {
  return (
    <div className="view view-coin">
      <div className="abar"><img src="/assets/logos/caisson-mark.svg" alt="" /><span>Koi</span><span className="livepill"><img src="/assets/logos/uniswap.svg" alt="" />Live on Uniswap v4</span></div>
      <div className="c-head"><img src="/assets/coins/koi.jpg" alt="" /><div><b>KOI / OKB</b><span>0x8f3a…51c2</span></div><em data-c="pct">+0.0%</em></div>
      <div className="c-chart">
        <svg viewBox="0 0 330 124" preserveAspectRatio="none">
          <path d={LINE + " L330,124 L0,124Z"} fill="rgba(200,242,76,.13)" />
          <path d={LINE} fill="none" stroke="#C8F24C" strokeWidth="2" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
        </svg>
      </div>
      <dl className="c-stats"><div><dt>Market cap</dt><dd data-c="mcap">$3.0K</dd></div><div><dt>Holders</dt><dd data-c="hold">1</dd></div><div><dt>Tax</dt><dd>3%</dd></div></dl>
      <div className="c-fee"><span>Your creator fees</span><b><output data-c="fee">0.0000</output><img src="/assets/logos/okb.png" alt="OKB" /></b></div>
      <ul className="c-tape" />
    </div>
  );
}
