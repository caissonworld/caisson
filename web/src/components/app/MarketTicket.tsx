"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { formatUnits, parseUnits, type Hex } from "viem";
import { chainNow } from "@/lib/app/api";
import { NATIVE, erc20Abi, launcherAbi } from "@/lib/app/chain";
import { amount as fmtAmount, compact, units, usd } from "@/lib/app/format";
import { useT } from "@/lib/app/i18n";
import { FEE_BPS, MX, NO_TAX, bestRoute, buildTrade, priceImpact, probeToken, reversed, routesFor, type Hop, type MarketPool, type Probe } from "@/lib/app/market";
import { withSlippage } from "@/lib/app/swap";
import type { MarketRow } from "@/lib/app/types";
import { Ic } from "./icons";
import { usePermit2, type Permit } from "./permit";
import { GAS_RESERVE, trim } from "./Ticket";
import { toast } from "./toast";
import { Avatar, Btn, QuoteLogo, Tip } from "./ui";
import { errorText, useTx, useWallet, xlayer } from "./wallet";

const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();
export const logoOf = (r: { address: string; logo: boolean }) =>
  same(r.address, MX.wokb) ? "/assets/logos/okb.png" : same(r.address, MX.usdc) ? "/assets/logos/usdc.svg" : r.logo ? `/api/x/market/logo/${r.address}` : null;

type Asset = { address: Hex; symbol: string; decimals: number; usd: number; image: string | null };

/**
 * Buy or sell any X Layer token through Uniswap. The CAISSON fee is taken in OKB or USDC inside the same transaction.
 * The OKB page trades the USDC/OKB pair from OKB's side, so buying there means paying with USDC.
 */
export function MarketTicket({ r, pools, okbUsd, initialSide = "buy" }: { r: MarketRow; pools: MarketPool[]; okbUsd: number; initialSide?: "buy" | "sell" }) {
  const t = useT();
  const w = useWallet();
  const { pub, address, d } = w;
  const tx = useTx();
  const { stage, setStage, allow } = usePermit2(tx);
  const [side, setSide] = useState<"buy" | "sell">(initialSide);
  const [pay, setPay] = useState<"OKB" | "USDC">("OKB");
  const [text, setText] = useState("");
  const [slip, setSlip] = useState(r.kind === "meme" ? 300 : 100);
  const [bal, setBal] = useState<{ in: bigint; key: string } | null>(null);
  const [quote, setQuote] = useState<{ key: string; route: Hop[]; out: bigint | null; impact: number | null } | null>(null);
  const [probe, setProbe] = useState<Probe | null | "unknown">(null);

  const isOkb = same(r.address, MX.wokb), isUsdc = same(r.address, MX.usdc);
  const isBuy = side === "buy";
  const okb: Asset = useMemo(() => ({ address: NATIVE as Hex, symbol: "OKB", decimals: 18, usd: okbUsd, image: "/assets/logos/okb.png" }), [okbUsd]);
  const usdc: Asset = useMemo(() => ({ address: MX.usdc as Hex, symbol: "USDC", decimals: 6, usd: 1, image: "/assets/logos/usdc.svg" }), []);
  const token: Asset = useMemo(() => (isOkb ? okb : { address: r.address, symbol: r.symbol, decimals: r.decimals, usd: r.priceUsd, image: logoOf(r) }), [isOkb, okb, r]);
  const money = isOkb ? usdc : isUsdc ? okb : pay === "OKB" ? okb : usdc;
  const inn = isBuy ? money : token;
  const out = isBuy ? token : money;

  // what the router really trades: `asset` against `cash`, from the asset's side
  const asset = isOkb ? (MX.usdc as Hex) : r.address;
  const cash = isOkb ? (NATIVE as Hex) : money.address;
  const buysAsset = isOkb ? !isBuy : isBuy;
  const routes = useMemo(() => {
    const list = routesFor(cash, asset, pools);
    return buysAsset ? list : list.map(reversed);
  }, [cash, asset, pools, buysAsset]);

  // a simulated buy and sell, once per token (and again every two minutes)
  useEffect(() => {
    if (r.kind === "major" || !pools.length) return;
    let on = true;
    const run = async () => {
      try {
        const best = await bestRoute(pub, routesFor(NATIVE as Hex, r.address, pools), 10n ** 16n, "buy", NO_TAX);
        if (!best) throw new Error("no route");
        const p = await probeToken(pub, best.route, r.address);
        if (on) setProbe(p);
      } catch {
        if (on) setProbe((old) => (old && old !== "unknown" ? old : "unknown"));
      }
    };
    void run();
    const id = setInterval(() => { if (!document.hidden) void run(); }, 120_000);
    return () => { on = false; clearInterval(id); };
  }, [pub, pools, r.address, r.kind]);
  const tax = useMemo(() => (probe && probe !== "unknown" ? { buyBps: probe.buyBps, sellBps: probe.sellBps } : NO_TAX), [probe]);

  const loadBal = useCallback(async () => {
    if (!address) return setBal(null);
    try {
      const v = inn.address === NATIVE ? await pub.getBalance({ address }) : await pub.readContract({ abi: erc20Abi, address: inn.address, functionName: "balanceOf", args: [address] });
      setBal({ in: v, key: inn.address });
    } catch {
      /* keep the last balance */
    }
  }, [pub, address, inn.address]);
  useEffect(() => {
    void loadBal();
    const id = setInterval(() => { if (!document.hidden) void loadBal(); }, 9000);
    return () => clearInterval(id);
  }, [loadBal]);

  const amountIn = useMemo(() => {
    const s = text.replace(",", ".").trim();
    if (!/^\d*\.?\d*$/.test(s) || s === "" || s === ".") return 0n;
    try {
      return parseUnits(s as `${number}`, inn.decimals);
    } catch {
      return 0n;
    }
  }, [text, inn.decimals]);
  const native = inn.address === NATIVE;
  const have = bal && bal.key === inn.address ? bal.in : null;
  const spendable = have === null ? null : native ? (have > GAS_RESERVE ? have - GAS_RESERVE : 0n) : have;

  const key = `${side}:${money.symbol}:${amountIn}`;
  const reqId = useRef(0);
  const [beat, setBeat] = useState(0);
  useEffect(() => {
    const id = setInterval(() => { if (!document.hidden) setBeat((n) => n + 1); }, 7000);
    return () => clearInterval(id);
  }, []);
  useEffect(() => {
    if (amountIn === 0n) return setQuote(null);
    const id = ++reqId.current;
    const timer = setTimeout(async () => {
      const s = buysAsset ? "buy" : "sell";
      const best = await bestRoute(pub, routes, amountIn, s, tax);
      if (id !== reqId.current) return;
      if (!best) return setQuote({ key, route: [], out: null, impact: null });
      setQuote((q) => ({ key, route: best.route, out: best.out, impact: q?.key === key ? q.impact : null }));
      const impact = await priceImpact(pub, best.route, amountIn, best.out, s, tax);
      if (id === reqId.current) setQuote({ key, route: best.route, out: best.out, impact });
    }, 260);
    return () => clearTimeout(timer);
  }, [key, amountIn, pub, routes, buysAsset, tax, beat]);

  const q = quote && quote.key === key ? quote : null;
  const outAmt = q?.out ?? null;
  const minOut = outAmt !== null ? withSlippage(outAmt, slip) : null;
  const inUsd = units(amountIn, inn.decimals) * inn.usd;
  const outUsd = outAmt === null ? null : units(outAmt, out.decimals) * out.usd;
  const feeAmt = buysAsset ? (amountIn * BigInt(FEE_BPS)) / 10_000n : outAmt === null ? null : (outAmt * BigInt(FEE_BPS)) / BigInt(10_000 - FEE_BPS);
  const feeSymbol = isOkb ? "OKB" : money.symbol;
  const feeDec = isOkb ? 18 : money.decimals;
  const show = (v: bigint, a: Asset) => { const n = units(v, a.decimals); return n >= 1000 ? compact(n) : fmtAmount(n); };

  const quick = isBuy ? (money.symbol === "OKB" ? ["0.1", "0.5", "1"] : ["10", "50", "100"]) : ["25%", "50%", "75%"];
  const setQuick = (v: string) => {
    if (v === "max" || v.endsWith("%")) {
      if (spendable === null) return w.openModal();
      const part = v === "max" ? spendable : (spendable * BigInt(parseInt(v))) / 100n;
      setText(trim(formatUnits(part, inn.decimals), Math.min(8, inn.decimals)));
    } else setText(v);
  };

  const short = spendable !== null && amountIn > 0n && amountIn > (native ? have! : spendable);
  const noRoute = pools.length === 0 || routes.length === 0;
  const cantSell = !!probe && probe !== "unknown" && probe.canBuy && !probe.canSell;
  const verb = isBuy ? t("Buy {s}", { s: token.symbol }) : t("Sell {s}", { s: token.symbol });
  const label = !address
    ? t("Connect wallet")
    : noRoute
      ? t("No Uniswap pool to trade in")
      : amountIn === 0n
        ? t("Enter an amount")
        : short
          ? t("Not enough {s}", { s: inn.symbol })
          : stage === "approve"
            ? t("Approving…")
            : stage === "permit"
              ? t("Sign in wallet…")
              : verb;

  async function submit() {
    if (!address) return w.openModal();
    if (amountIn === 0n || minOut === null || outAmt === null || short || !q) return;
    try {
      let permit: Permit | undefined;
      if (!native) {
        const ok = await allow(inn.address, inn.symbol, amountIn);
        if (!ok) return setStage("");
        permit = ok.permit;
      }
      setStage("swap");
      const feeTo = await pub.readContract({ abi: launcherAbi, address: d.launcher, functionName: "treasury" });
      const call = buildTrade({ side: buysAsset ? "buy" : "sell", route: q.route, money: cash, amountIn, minOut, feeTo, permit, deadline: BigInt(chainNow() + 1200) });
      const done = await tx.run(
        verb,
        async (cl) => {
          // a dry run first: a trade that would fail is stopped here, before it costs gas
          await pub.call({ account: address, to: call.to, data: call.data, value: call.value });
          return cl.sendTransaction({ account: cl.account!, chain: xlayer, to: call.to, data: call.data, value: call.value });
        },
        t("Received about {x}", { x: `${show(outAmt, out)} ${out.symbol}` }),
      );
      if (done) {
        setText("");
        void loadBal();
        setTimeout(() => void loadBal(), 2500);
      }
    } catch (e) {
      toast({ kind: "fail", title: t("Trade failed"), text: errorText(e) });
    } finally {
      setStage("");
    }
  }

  const pick = (s: "buy" | "sell") => { setSide(s); setText(""); };
  const hopName = (h: Hop) => `v${h.pool.v}`;
  const symbolOf = (a: Hex) => (same(a, NATIVE) || same(a, MX.wokb) ? "OKB" : same(a, MX.usdc) ? "USDC" : same(a, MX.usdt0) ? "USD₮0" : same(a, MX.usdg) ? "USDG" : r.symbol);

  return (
    <div className="a-ticket">
      <div className="a-side" role="group" aria-label={t("Side")}>
        <button type="button" data-side="buy" aria-pressed={isBuy} onClick={() => pick("buy")}>{t("Buy")}</button>
        <button type="button" data-side="sell" aria-pressed={!isBuy} onClick={() => pick("sell")}>{t("Sell")}</button>
      </div>

      {!isOkb && !isUsdc ? (
        <div className="a-paywith">
          <span>{isBuy ? t("Pay with") : t("Receive")}</span>
          {(["OKB", "USDC"] as const).map((m) => (
            <button key={m} type="button" aria-pressed={pay === m} onClick={() => { setPay(m); if (isBuy) setText(""); }}><QuoteLogo symbol={m} />{m}</button>
          ))}
        </div>
      ) : null}

      <div className="a-amount">
        <div className="a-amount-top">
          <span>{isBuy ? t("You pay") : t("You sell")}</span>
          <button type="button" onClick={() => setQuick("max")} title={t("Use all")}>{t("Balance")} {have === null ? "–" : show(have, inn)}</button>
        </div>
        <div className="a-amount-row">
          <input inputMode="decimal" autoComplete="off" spellCheck={false} placeholder="0" aria-label={t("Amount")} value={text} onChange={(e) => { if (/^\d*[.,]?\d*$/.test(e.target.value)) setText(e.target.value); }} />
          <span className="a-unit"><Avatar src={inn.image} size={22} /><span className="a-trunc" style={{ maxWidth: 96 }}>{inn.symbol}</span></span>
        </div>
        <div className="a-amount-top"><span className="a-mono">{amountIn > 0n ? `≈ ${usd(inUsd, { compact: false })}` : " "}</span></div>
      </div>
      <div className="a-quick">
        {quick.map((v) => <button key={v} type="button" onClick={() => setQuick(v)}>{v}</button>)}
        <button type="button" onClick={() => setQuick("max")}>{t("Max")}</button>
      </div>

      <dl className="a-lines">
        <div>
          <dt>{t("You receive")}</dt>
          <dd>
            <span className="a-swap" key={outAmt === null ? "n" : "y"}>
              {amountIn === 0n ? "–" : outAmt === null ? (q ? "–" : <i className="a-spin" style={{ width: 12, height: 12 }} />) : `${show(outAmt, out)} ${out.symbol}`}
            </span>
            {outUsd !== null && amountIn > 0n && out.usd > 0 ? <span className="a-mute"> · {usd(outUsd, { compact: false })}</span> : null}
          </dd>
        </div>
        <div><dt>{t("Minimum")}<Tip text={t("If the price moves and you would get less than this, the trade is cancelled.")} /></dt><dd>{minOut === null || amountIn === 0n ? "–" : `${show(minOut, out)} ${out.symbol}`}</dd></div>
        <div>
          <dt>{t("CAISSON fee")}<Tip text={t("0.5% of the trade, paid in OKB or USDC inside the same transaction and already included in the amounts shown. Coins launched on CAISSON do not have this fee.")} /></dt>
          <dd>0.5%{amountIn > 0n && feeAmt !== null ? <span className="a-mute"> · {fmtAmount(units(feeAmt, feeDec), feeSymbol)}</span> : null}</dd>
        </div>
        {tax.buyBps || tax.sellBps ? (
          <div><dt>{t("Token's own tax")}<Tip text={t("This token takes part of every transfer. Measured with a simulated buy and sell.")} /></dt><dd className="a-down">{(tax.buyBps / 100).toFixed(1)}% / {(tax.sellBps / 100).toFixed(1)}%</dd></div>
        ) : null}
        <div>
          <dt>{t("Price impact")}<Tip text={t("How much your own trade moves the price. Small pools move a lot.")} /></dt>
          <dd className={q?.impact && q.impact > 5 ? "a-down" : undefined}>{q?.impact === null || q?.impact === undefined ? "–" : q.impact < 0.01 ? "<0.01%" : `${q.impact.toFixed(2)}%`}</dd>
        </div>
        <div>
          <dt>{t("Slippage")}</dt>
          <dd className="a-row" style={{ gap: 4, justifyContent: "flex-end" }}>
            {[50, 100, 300, 500].map((s) => (
              <button key={s} type="button" className="a-pill a-mono" data-tone={slip === s ? "ink" : undefined} aria-pressed={slip === s} onClick={() => setSlip(s)}>{s / 100}%</button>
            ))}
          </dd>
        </div>
        {q?.route.length ? (
          <div><dt>{t("Route")}</dt><dd className="a-row" style={{ gap: 5, justifyContent: "flex-end", flexWrap: "wrap" }}><img className="a-qlogo" src="/assets/logos/uniswap.svg" alt="Uniswap" />{[symbolOf(q.route[0]!.from), ...q.route.map((h) => symbolOf(h.to))].join(" → ")}<span className="a-mute">{q.route.map(hopName).join("+")}</span></dd></div>
        ) : null}
      </dl>

      {q && outAmt === null && amountIn > 0n ? <p className="a-hint" data-err>{t("This amount cannot be traded right now.")}</p> : null}
      {q?.impact && q.impact > 10 ? <p className="a-hint" data-err>{t("This trade moves the price by {x}. Try a smaller amount.", { x: `${q.impact.toFixed(0)}%` })}</p> : null}
      {r.kind === "major" || !pools.length ? null : (
        <p className="a-probe" data-s={probe === null ? "wait" : probe === "unknown" ? "unknown" : cantSell || !probe.canBuy ? "warn" : "pass"}>
          {probe === null ? <i className="a-spin" style={{ width: 13, height: 13 }} /> : <Ic n={probe !== "unknown" && probe.canBuy && probe.canSell ? "check" : "info"} />}
          <span>
            {probe === null
              ? t("Simulating a buy and a sell…")
              : probe === "unknown"
                ? t("The buy and sell simulation could not run. Unknown, not a pass.")
                : !probe.canBuy
                  ? t("A simulated buy did not go through just now.")
                  : cantSell
                    ? t("In a simulation this token could be bought but not sold.")
                    : <>{t("A simulated buy and sell both went through just now.")}{probe.costPct !== null && probe.costPct >= 3 ? <> {t("Doing both costs about {x} in fees and taxes.", { x: `${probe.costPct.toFixed(1)}%` })}</> : null}</>}
          </span>
        </p>
      )}

      <Btn kind={!address ? "dark" : isBuy ? "buy" : "sell"} size="l" block step={stage === "swap" || stage === "approve" ? tx.step : "idle"} busy={stage === "permit"} disabled={!!address && (noRoute || amountIn === 0n || short || outAmt === null)} onClick={() => void submit()}>
        {label}
      </Btn>
    </div>
  );
}
