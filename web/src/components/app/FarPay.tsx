"use client";
// The buy panel when the money is on another network: pick what to pay with, send it, watch it arrive as OKB in the
// same wallet, then buy the coin with it. Two confirmations; lib/app/far.ts explains why the money stays the buyer's.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { formatUnits, parseUnits, type Hex } from "viem";
import { chainNow, useNow } from "@/lib/app/api";
import { NATIVE } from "@/lib/app/chain";
import { assetLogo, assetOf, FAR_ASSETS, FAR_NETS, farApprovals, FarError, farOffer, farPage, farState, isCoin, MIN_USD, netOf, OFFER_MS, type FarAsset, type FarOffer, type FarTrip } from "@/lib/app/far";
import { amount as fmtAmount, tokens as fmtTokens, units, usd } from "@/lib/app/format";
import { useT, type TFn } from "@/lib/app/i18n";
import { buildShared } from "@/lib/app/affiliate";
import { buildTrade, NO_TAX, okbRoute, quoteRoute } from "@/lib/app/market";
import { withSlippage } from "@/lib/app/swap";
import type { Coin } from "@/lib/app/types";
import { Ic } from "./icons";
import { EarnerLine, useEarner } from "./Affiliate";
import { GAS_RESERVE, trim } from "./Ticket";
import { toast } from "./toast";
import { Btn, Menu, Tip } from "./ui";
import { errorText, useTx, useWallet, xlayer } from "./wallet";

// ------------------------------------------------------------------ a payment on its way, kept in this browser

const tripKey = (wallet: string, coin: string) => `caisson.far.${wallet.toLowerCase()}.${coin.toLowerCase()}`;
export function readTrip(wallet: string, coin: string): FarTrip | null {
  try {
    const x = JSON.parse(localStorage.getItem(tripKey(wallet, coin)) ?? "null") as FarTrip | null;
    return x && assetOf(x.asset) && /^0x[0-9a-f]{64}$/i.test(x.hash) ? x : null;
  } catch {
    return null;
  }
}
function useTrip(wallet: Hex | null, coin: Hex) {
  const [trip, setTrip] = useState<FarTrip | null>(null);
  useEffect(() => setTrip(wallet ? readTrip(wallet, coin) : null), [wallet, coin]);
  const save = useCallback((next: FarTrip | null) => {
    setTrip(next);
    if (!wallet) return;
    try {
      if (next) localStorage.setItem(tripKey(wallet, coin), JSON.stringify(next));
      else localStorage.removeItem(tripKey(wallet, coin));
    } catch {
      /* private window: the payment still shows until the tab closes */
    }
  }, [wallet, coin]);
  return [trip, save] as const;
}

type Holdings = Record<string, { bal: string; ok?: string }>;
const ask = async <T,>(path: string, init?: RequestInit): Promise<T> => {
  const r = await fetch(`/api/far${path}`, init);
  if (!r.ok) throw new Error(`far ${r.status}`);
  return (await r.json()) as T;
};
const get = (url: string, init?: { signal?: AbortSignal }) => fetch(url, init);
const wait = (ms: number) => new Promise((f) => setTimeout(f, ms));

const whyText = (t: TFn, e: unknown) => {
  const why = e instanceof FarError ? e.why : "offline";
  if (why === "none") return t("No way across for this amount right now. Below about ${n} it often is too small.", { n: MIN_USD });
  if (why === "busy") return t("Too many price checks from your connection. Try again in a few minutes.");
  if (why === "costly") return t("Crossing would cost too much of this amount. Try a larger one or another network.");
  if (why === "odd") return t("The price that came back did not match your request, so it was refused. Try again.");
  return t("The crossing service does not answer right now. Try again in a moment.");
};

// ------------------------------------------------------------------ small parts

export const FarMarks = () => <span className="a-marks" aria-hidden>{FAR_NETS.slice(0, 3).map((n) => <img key={n.id} src={n.logo} alt="" />)}</span>;
const AssetMark = ({ a }: { a: FarAsset }) => <span className="a-fars" aria-hidden><img src={assetLogo(a)} alt="" /><img src={netOf(a.net).logo} alt="" /></span>;

function Picker({ value, onChange, holdings }: { value: FarAsset; onChange: (a: FarAsset) => void; holdings: Holdings | null }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  // what the wallet really holds comes first; the rest keeps its order
  const list = useMemo(() => {
    const has = (a: FarAsset) => Number(BigInt(holdings?.[a.id]?.bal ?? "0") > 0n);
    return [...FAR_ASSETS].sort((a, b) => has(b) - has(a));
  }, [holdings]);
  return (
    <Menu
      open={open}
      setOpen={setOpen}
      align="right"
      trigger={
        <button type="button" className="a-unit a-farpick" aria-haspopup="menu" aria-expanded={open} aria-label={`${value.symbol}, ${netOf(value.net).name}`} onClick={() => setOpen(!open)}>
          <AssetMark a={value} />{value.symbol}<Ic n="chev" />
        </button>
      }
    >
      {list.map((a) => {
        const h = holdings?.[a.id];
        return (
          <button key={a.id} type="button" role="menuitemradio" aria-checked={a.id === value.id} aria-selected={a.id === value.id} className="a-menu-item" onClick={() => { onChange(a); setOpen(false); }}>
            <AssetMark a={a} />
            <span className="a-farname"><b>{a.symbol}</b><small>{netOf(a.net).name}</small></span>
            <span className="a-farbal" title={h ? undefined : t("Balance unknown")}>{h ? fmtAmount(units(h.bal, a.decimals)) : "–"}</span>
          </button>
        );
      })}
    </Menu>
  );
}

/** What an amount of OKB buys right now, hook and tax included. */
function useBuys(c: Coin, okb: bigint) {
  const { pub, d } = useWallet();
  const now = useNow(1);
  const route = useMemo(() => okbRoute(c.address, c.quote, d.hook), [c.address, c.quote, d.hook]);
  const [got, setGot] = useState<{ okb: bigint; out: bigint | null } | null>(null);
  const seq = useRef(0);
  useEffect(() => {
    if (okb <= 0n) return setGot(null);
    const id = ++seq.current;
    const timer = setTimeout(() => {
      quoteRoute(pub, route, okb, "buy", NO_TAX, 0).then(
        (out) => { if (id === seq.current) setGot({ okb, out }); },
        () => { if (id === seq.current) setGot({ okb, out: null }); },
      );
    }, 200);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pub, route, okb, now - (now % 8)]);
  const fresh = got && got.okb === okb ? got : null;
  return { route, out: fresh?.out ?? null, failed: fresh !== null && fresh.out === null };
}

// ------------------------------------------------------------------ the panel

export function FarPay({ c }: { c: Coin }) {
  const { address } = useWallet();
  const [trip, save] = useTrip(address, c.address);
  return trip ? <Crossing key={trip.hash} c={c} trip={trip} save={save} /> : <Send c={c} save={save} />;
}

function Send({ c, save }: { c: Coin; save: (x: FarTrip) => void }) {
  const t = useT();
  const w = useWallet();
  const { address, pub, d } = w;
  const practice = d.network === "fork";
  const [a, setA] = useState<FarAsset>(FAR_ASSETS[0]!);
  const [text, setText] = useState("");
  const [holdings, setHoldings] = useState<Holdings | null>(null);
  const [offer, setOffer] = useState<FarOffer | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [work, setWork] = useState<"" | "check" | "approve" | "send">("");
  const picked = useRef(false);
  const net = netOf(a.net);

  useEffect(() => {
    setHoldings(null);
    if (!address) return;
    let on = true;
    const load = () => ask<Holdings>(`?wallet=${address}`).then(
      (h) => {
        if (!on) return;
        setHoldings(h);
        // start with something the wallet can really pay with
        const first = FAR_ASSETS.find((x) => BigInt(h[x.id]?.bal ?? "0") > x.keep);
        if (first && !picked.current) { picked.current = true; setA(first); }
      },
      () => { /* unknown stays unknown */ },
    );
    void load();
    const id = setInterval(() => { if (!document.hidden) void load(); }, 20_000);
    return () => { on = false; clearInterval(id); };
  }, [address]);

  const amount = useMemo(() => {
    const s = text.replace(",", ".");
    if (!/^\d+\.?\d*$|^\.\d+$/.test(s)) return 0n;
    try { return parseUnits(s as `${number}`, a.decimals); } catch { return 0n; }
  }, [text, a]);
  const bal = holdings?.[a.id] ? BigInt(holdings[a.id]!.bal) : null;
  const spendable = bal === null ? null : bal > a.keep ? bal - a.keep : 0n;
  const over = bal !== null && amount > bal;
  const coinBal = holdings?.[`${a.net}-${net.coin}`]?.bal;
  const noGas = !isCoin(a) && coinBal === "0";

  // one price per pause in typing: LI.FI allows each visitor about 75 of them in two hours
  useEffect(() => {
    setOffer(null);
    setProblem(null);
    if (!address || amount === 0n) return;
    const stop = new AbortController();
    const timer = setTimeout(() => {
      farOffer(get, a, address, amount, Date.now(), stop.signal).then(setOffer, (e) => { if (!stop.signal.aborted) setProblem(whyText(t, e)); });
    }, 650);
    return () => { clearTimeout(timer); stop.abort(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [address, a, amount]);

  const buys = useBuys(c, offer?.okb ?? 0n);
  const sum = (x: bigint) => `${trim(formatUnits(x, a.decimals), 6)} ${a.symbol}`;

  async function mined(hash: Hex) {
    for (let i = 0; i < 60; i++) {
      await wait(2_500);
      const r = await ask<{ state: string }>(`?net=${a.net}&tx=${hash}`).catch(() => null);
      if (r?.state === "ok") return true;
      if (r?.state === "failed") return false;
    }
    return false;
  }

  async function send() {
    if (!address) return w.openModal();
    if (!offer || over || work) return;
    const title = t("Send {x} from {n}", { x: sum(amount), n: net.name });
    setWork("check");
    let note: number | undefined;
    const fail = (why: string) => { toast({ id: note, kind: "fail", title, text: why }); };
    try {
      const before = await pub.getBalance({ address });
      let o = offer, hash: Hex | null;
      if (practice) {
        setWork("send");
        hash = (await ask<{ hash: Hex }>("", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ wallet: address, okb: o.okb.toString() }) })).hash;
      } else {
        const [hold, who] = await Promise.all([ask<Holdings>(`?wallet=${address}`), ask<{ kind: string }>(`?net=${a.net}&code=${address}`)]);
        if (who.kind !== "key") return fail(t("This wallet is a contract on {n}. The same address may not be yours on X Layer, so it cannot pay from here.", { n: net.name }));
        const h = hold[a.id];
        if (!h) return fail(t("Your balance on {n} could not be read. Try again in a moment.", { n: net.name }));
        if (BigInt(h.bal) < amount) return fail(t("Not enough {s}", { s: a.symbol }));
        const approvals = farApprovals(a, amount, BigInt(h.ok ?? "0"));
        for (const x of approvals) {
          setWork("approve");
          note = toast({ id: note, kind: "wallet", title: t("Allow {x}", { x: sum(amount) }), text: t("Confirm in your wallet") });
          const ok = await w.sendOn(a.net, { ...x, value: 0n });
          if (!ok) return;
          toast({ id: note, kind: "pending", title: t("Allow {x}", { x: sum(amount) }), text: t("Waiting for {n}", { n: net.name }) });
          if (!(await mined(ok))) return fail(t("The approval did not go through on {n}.", { n: net.name }));
        }
        if (approvals.length > 0 || Date.now() - o.at > OFFER_MS) {
          o = await farOffer(get, a, address, amount, Date.now());
          setOffer(o);
          if (o.okbMin * 100n < offer.okbMin * 99n) {
            toast({ id: note, kind: "info", title, text: t("The price moved. Check the new amount and press again.") });
            return;
          }
        }
        setWork("send");
        note = toast({ id: note, kind: "wallet", title, text: t("Confirm in your wallet") });
        hash = await w.sendOn(a.net, { to: o.tx.to, data: o.tx.data, value: o.tx.value });
      }
      if (!hash) return;
      toast({ id: note, kind: "ok", title, text: t("On its way to X Layer") });
      save({ wallet: address, coin: c.address, symbol: c.symbol, asset: a.id, amount: amount.toString(), hash, sentAt: Date.now(), seconds: practice ? 12 : o.seconds, okbMin: o.okbMin.toString(), before: before.toString(), state: "crossing" });
    } catch (e) {
      fail(e instanceof FarError ? whyText(t, e) : errorText(e));
    } finally {
      setWork("");
    }
  }

  const pending = amount > 0n && !offer && !problem && !!address;
  const dash = amount === 0n || problem || !address ? "–" : <i className="a-spin" style={{ width: 12, height: 12 }} />;
  return (
    <>
      <div className="a-amount">
        <div className="a-amount-top">
          <span>{t("You pay from {n}", { n: net.name })}</span>
          <button type="button" title={t("Use all")} onClick={() => (spendable === null ? !address && w.openModal() : setText(trim(formatUnits(spendable, a.decimals), 6)))}>
            {t("Balance")} {bal === null ? "–" : fmtAmount(units(bal, a.decimals))}
          </button>
        </div>
        <div className="a-amount-row">
          <input inputMode="decimal" autoComplete="off" spellCheck={false} placeholder="0" aria-label={t("Amount")} value={text} onChange={(e) => { if (/^\d*[.,]?\d*$/.test(e.target.value)) setText(e.target.value); }} />
          <Picker value={a} onChange={(x) => { picked.current = true; setA(x); setText(""); }} holdings={holdings} />
        </div>
        <div className="a-amount-top"><span className="a-mono">{offer && offer.inUsd > 0 ? `≈ ${usd(offer.inUsd, { compact: false })}` : " "}</span></div>
      </div>
      <div className="a-quick">
        {["25%", "50%", "75%"].map((q) => (
          <button key={q} type="button" onClick={() => (spendable === null ? !address && w.openModal() : setText(trim(formatUnits((spendable * BigInt(parseInt(q))) / 100n, a.decimals), 6)))}>{q}</button>
        ))}
        <button type="button" onClick={() => (spendable === null ? !address && w.openModal() : setText(trim(formatUnits(spendable, a.decimals), 6)))}>{t("Max")}</button>
      </div>

      <dl className="a-lines">
        <div><dt>{t("Arrives on X Layer")}</dt><dd>{offer ? `≈ ${fmtAmount(units(offer.okb, 18), "OKB")}` : dash}</dd></div>
        <div><dt>{t("Which buys about")}<Tip text={t("At the current price. You see the exact amount again before you confirm the buy.")} /></dt><dd>{offer ? (buys.out !== null ? `${fmtTokens(buys.out)} ${c.symbol}` : buys.failed ? "–" : <i className="a-spin" style={{ width: 12, height: 12 }} />) : dash}</dd></div>
        <div><dt>{t("Cost of crossing")}<Tip text={t("Kept by LI.FI and the bridge it picks, not by CAISSON. Already included in the amounts shown.")} /></dt><dd>{offer ? usd(offer.costUsd, { compact: false }) : dash}</dd></div>
        <div><dt>{t("{n} network fee", { n: net.name })}</dt><dd>{offer ? `≈ ${usd(offer.gasUsd, { compact: false })}` : dash}</dd></div>
        <div><dt>{t("Takes about")}</dt><dd>{offer ? t("{n} seconds", { n: offer.seconds }) : dash}</dd></div>
      </dl>

      {problem ? <p className="a-hint" data-err>{problem}</p> : null}
      {noGas ? <p className="a-hint" data-err>{t("You also need a little {s} on {n} for its network fee.", { s: net.coin, n: net.name })}</p> : null}
      <p className="a-hint">{t("Two confirmations: your {s} arrives as OKB in your own X Layer wallet, then that OKB buys {c}. You can stop in between and keep the OKB.", { s: a.symbol, c: `$${c.symbol}` })}</p>
      {practice ? <p className="a-hint">{t("Practice: real prices, test money. Nothing leaves a real wallet.")}</p> : null}

      <Btn kind={address ? "buy" : "dark"} size="l" block busy={work !== ""} disabled={!!address && (amount === 0n || over || !offer)} onClick={() => void send()}>
        {!address ? t("Connect wallet") : amount === 0n ? t("Enter an amount") : over ? t("Not enough {s}", { s: a.symbol }) : work === "approve" ? t("Approving…") : work ? t("Confirm in wallet") : pending ? t("Finding a way across…") : t("Send {x} from {n}", { x: sum(amount), n: net.name })}
      </Btn>
    </>
  );
}

function Crossing({ c, trip, save }: { c: Coin; trip: FarTrip; save: (x: FarTrip | null) => void }) {
  const t = useT();
  const { pub, address, d } = useWallet();
  const tx = useTx();
  const now = useNow(1);
  const practice = d.network === "fork";
  const a = assetOf(trip.asset)!, net = netOf(a.net);
  const [bal, setBal] = useState<bigint | null>(null);
  const [slip, setSlip] = useState(300);
  const crossing = trip.state === "crossing", arrived = trip.state === "arrived";

  // Three witnesses: the origin network (did the payment get into a block), the wallet's own OKB, and LI.FI.
  const mined = useRef(false);
  const told = useRef(0);
  useEffect(() => {
    if (!crossing || !address) return;
    let on = true;
    const look = async () => {
      const before = BigInt(trip.before), okbMin = BigInt(trip.okbMin);
      const held = await pub.getBalance({ address }).catch(() => null);
      if (!on) return;
      if (held !== null) setBal(held);
      if (held !== null && held >= before + okbMin) {
        // other OKB may have come in at the same moment: never spend more than this payment can have brought
        const most = (okbMin * 102n) / 100n, came = held - before;
        return save({ ...trip, state: "arrived", okb: (came < most ? came : most).toString() });
      }
      if (practice) return;
      if (!mined.current) {
        const r = await ask<{ state: string }>(`?net=${a.net}&tx=${trip.hash}`).catch(() => null);
        if (!on) return;
        if (r?.state === "failed") return save({ ...trip, state: "failed" });
        mined.current = r?.state === "ok";
      }
      const s = await farState(get, trip.hash, a.net).catch(() => null);
      if (!on || !s || s.at === "crossing") return;
      if (s.at !== "arrived") return save({ ...trip, state: s.at });
      // LI.FI says it is there: give our own view of the wallet a moment to agree
      told.current ||= Date.now();
      if (Date.now() - told.current > 20_000) save({ ...trip, state: "arrived", okb: s.okb.toString() });
    };
    void look();
    const id = setInterval(() => void look(), 5_000);
    return () => { on = false; clearInterval(id); };
  }, [crossing, address, pub, trip, a.net, practice, save]);

  useEffect(() => {
    if (!arrived || !address) return;
    const load = () => pub.getBalance({ address }).then(setBal, () => undefined);
    void load();
    const id = setInterval(() => void load(), 8_000);
    return () => clearInterval(id);
  }, [arrived, address, pub]);

  const spend = useMemo(() => {
    if (!arrived || bal === null) return 0n;
    const free = bal > GAS_RESERVE ? bal - GAS_RESERVE : 0n, got = BigInt(trip.okb ?? "0");
    return got < free ? got : free;
  }, [arrived, bal, trip.okb]);
  const { route, out, failed } = useBuys(c, spend);
  const { earner, check } = useEarner(c);
  const minOut = out === null ? null : withSlippage(out, slip);
  const empty = arrived && bal !== null && spend === 0n;

  async function buy() {
    if (minOut === null || spend === 0n || !address) return;
    const pays = await check(true);
    const trade = { side: "buy", route, money: NATIVE, amountIn: spend, minOut, feeTo: d.hook, feeBps: 0, deadline: BigInt(chainNow() + 1200) } as const;
    const call = pays ? buildShared({ ...trade, affiliate: d.affiliate!, coin: c.address, link: pays, trader: address }) : buildTrade(trade);
    const r = await tx.run(
      t("Buy {s}", { s: `$${c.symbol}` }),
      (cl) => cl.sendTransaction({ account: cl.account!, chain: xlayer, to: call.to, data: call.data, value: call.value }),
      t("Received about {x}", { x: `${fmtTokens(out)} $${c.symbol}` }),
    );
    if (r) save(null);
  }

  const sent = `${trim(formatUnits(BigInt(trip.amount), a.decimals), 6)} ${a.symbol}`;
  const gone = now > 0 ? Math.max(0, Math.floor((Date.now() - trip.sentAt) / 1000)) : 0;
  const slow = crossing && gone > Math.max(180, trip.seconds * 5);
  const okb = fmtAmount(units(trip.okb ?? "0", 18), "OKB");
  const bad = trip.state === "failed" || trip.state === "stuck";
  return (
    <>
      <ol className="a-trip">
        <li data-s={trip.state === "failed" ? "bad" : "done"}>
          <span className="a-trip-dot"><Ic n={trip.state === "failed" ? "x" : "check"} /></span>
          <div>
            <b>{trip.state === "failed" ? t("The payment on {n} failed", { n: net.name }) : t("{x} sent from {n}", { x: sent, n: net.name })}</b>
            {trip.state === "failed" ? <small>{t("Your {s} did not leave your wallet.", { s: a.symbol })}</small> : practice ? <small>{t("Practice payment")}</small> : <small><a href={`${net.explorer}/tx/${trip.hash}`} target="_blank" rel="noreferrer">{t("See it on {n}", { n: net.name })}</a></small>}
          </div>
        </li>
        {trip.state === "failed" ? null : (
          <li data-s={crossing ? "now" : arrived || trip.state === "returned" ? "done" : "bad"}>
            <span className="a-trip-dot">{crossing ? <i className="a-spin" style={{ width: 12, height: 12 }} /> : <Ic n={bad ? "x" : "check"} />}</span>
            <div>
              <b>{crossing ? t("Crossing to X Layer") : arrived ? t("{x} arrived in your wallet", { x: okb }) : trip.state === "returned" ? t("The money came back to you on {n}", { n: net.name }) : t("The crossing did not finish")}</b>
              {crossing ? <small>{t("{a} s so far, usually about {b} s. You can close this page and come back.", { a: gone, b: trip.seconds })}</small> : null}
              {crossing ? <span className="a-trip-bar" aria-hidden><i style={{ transform: `scaleX(${Math.min(0.96, gone / Math.max(1, trip.seconds * 1.15))})` }} /></span> : null}
              {trip.state === "returned" ? <small>{t("The bridge could not deliver it this time. Nothing was bought.")}</small> : null}
              {slow || trip.state === "stuck" ? <small>{t("This takes longer than usual.")} <a href={farPage(trip.hash)} target="_blank" rel="noreferrer">{t("Follow the payment at LI.FI")}</a></small> : null}
            </div>
          </li>
        )}
        {bad || trip.state === "returned" ? null : (
          <li data-s={arrived ? "now" : "wait"}>
            <span className="a-trip-dot"><Ic n="bolt" /></span>
            <div>
              <b>{t("Buy {s}", { s: `$${c.symbol}` })}</b>
              {arrived ? null : <small>{t("You confirm this once the OKB is here.")}</small>}
            </div>
          </li>
        )}
      </ol>

      {arrived ? (
        <>
          <dl className="a-lines">
            <div><dt>{t("You pay")}</dt><dd>{spend > 0n ? fmtAmount(units(spend, 18), "OKB") : "–"}</dd></div>
            <div><dt>{t("You receive")}</dt><dd>{out !== null ? `${fmtTokens(out)} ${c.symbol}` : failed || empty ? "–" : <i className="a-spin" style={{ width: 12, height: 12 }} />}</dd></div>
            <div><dt>{t("Minimum")}<Tip text={t("If the price moves and you would get less than this, the trade is cancelled.")} /></dt><dd>{minOut === null ? "–" : `${fmtTokens(minOut)} ${c.symbol}`}</dd></div>
            <div>
              <dt>{t("Slippage")}</dt>
              <dd className="a-row" style={{ gap: 4, justifyContent: "flex-end" }}>
                {[100, 300, 500].map((s) => <button key={s} type="button" className="a-pill a-mono" data-tone={slip === s ? "ink" : undefined} aria-pressed={slip === s} onClick={() => setSlip(s)}>{s / 100}%</button>)}
              </dd>
            </div>
            {earner(true) ? <EarnerLine a={earner(true)!} /> : null}
          </dl>
          {failed ? <p className="a-hint" data-err>{t("This amount cannot be bought right now. In a coin's first 2 minutes one buy is limited to 1% of the supply.")}</p> : null}
          {empty ? <p className="a-hint" data-err>{t("Your wallet shows no OKB to spend on X Layer right now. If it was just delivered, wait a few seconds.")}</p> : null}
          <Btn kind="buy" size="l" block step={tx.step} disabled={minOut === null || spend === 0n} onClick={() => void buy()}>{t("Buy {s}", { s: `$${c.symbol}` })}</Btn>
          <Btn kind="ghost" block disabled={tx.busy} onClick={() => save(null)}>{t("Keep the OKB instead")}</Btn>
        </>
      ) : crossing && !slow ? null : (
        <Btn kind="line" block onClick={() => save(null)}>{crossing ? t("Stop following this payment") : t("Start over")}</Btn>
      )}
    </>
  );
}
