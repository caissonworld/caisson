"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { formatUnits, parseUnits, toFunctionSelector, type Hex } from "viem";
import { chainNow, useNow } from "@/lib/app/api";
import { erc20Abi, quoterAbi, XL } from "@/lib/app/chain";
import { amount as fmtAmount, bps, isNative, quoteDecimals, tokens as fmtTokens, units, usd } from "@/lib/app/format";
import { useT } from "@/lib/app/i18n";
import { buildSwap, poolKeyOf, withSlippage, zeroForOne } from "@/lib/app/swap";
import type { Coin } from "@/lib/app/types";
import { Ic } from "./icons";
import { usePermit2, type Permit } from "./permit";
import { toast } from "./toast";
import { Avatar, Btn, QuoteLogo, Tip } from "./ui";
import { errorText, useTx, useWallet, xlayer } from "./wallet";

const SNIPE = toFunctionSelector("error SnipeLimit(uint256,uint256)").slice(2);
/** Leave a little OKB for gas when the whole balance is used. */
export const GAS_RESERVE = 2_000_000_000_000_000n; // 0.002 OKB

export function useBalances(c: Coin) {
  const { pub, address } = useWallet();
  const [bal, setBal] = useState<{ quote: bigint; token: bigint } | null>(null);
  const load = useCallback(async () => {
    if (!address) return setBal(null);
    try {
      const [q, tk] = await Promise.all([
        isNative(c.quote) ? pub.getBalance({ address }) : pub.readContract({ abi: erc20Abi, address: c.quote, functionName: "balanceOf", args: [address] }),
        pub.readContract({ abi: erc20Abi, address: c.address, functionName: "balanceOf", args: [address] }),
      ]);
      setBal({ quote: q, token: tk });
    } catch {
      /* keep the last balances */
    }
  }, [pub, address, c.quote, c.address]);
  useEffect(() => {
    void load();
    const id = setInterval(() => { if (!document.hidden) void load(); }, 9000);
    return () => clearInterval(id);
  }, [load]);
  return { bal, reload: load };
}

export function Ticket({ c, okbUsd, initialSide = "buy" }: { c: Coin; okbUsd: number; initialSide?: "buy" | "sell" }) {
  const t = useT();
  const w = useWallet();
  const { pub, address, d } = w;
  const now = useNow(1);
  const tx = useTx();
  const [side, setSide] = useState<"buy" | "sell">(initialSide);
  const [text, setText] = useState("");
  const [slip, setSlip] = useState(300);
  const [quote, setQuote] = useState<{ key: string; out: bigint | null; error: string | null } | null>(null);
  const { stage, setStage, allow } = usePermit2(tx);
  const { bal, reload } = useBalances(c);

  const isBuy = side === "buy";
  const native = isNative(c.quote);
  const qDec = quoteDecimals(c.quote);
  const inDec = isBuy ? qDec : 18;
  const usdPerQuote = native ? okbUsd : 1;
  const key = useMemo(() => poolKeyOf(c.address, c.quote, d.hook), [c.address, c.quote, d.hook]);

  const amountIn = useMemo(() => {
    const s = text.replace(",", ".").trim();
    if (!/^\d*\.?\d*$/.test(s) || s === "" || s === ".") return 0n;
    try {
      return parseUnits(s as `${number}`, inDec);
    } catch {
      return 0n;
    }
  }, [text, inDec]);
  const have = bal ? (isBuy ? bal.quote : bal.token) : null;
  const spendable = have === null ? null : isBuy && native ? (have > GAS_RESERVE ? have - GAS_RESERVE : 0n) : have;

  // live quote from the Uniswap v4 Quoter (it runs the real swap, hook and tax included, then reverts)
  const reqId = useRef(0);
  useEffect(() => {
    const k = `${side}:${amountIn}`;
    if (amountIn === 0n) return setQuote(null);
    const id = ++reqId.current;
    const timer = setTimeout(async () => {
      try {
        const { result } = await pub.simulateContract({
          abi: quoterAbi,
          address: XL.quoter as Hex,
          functionName: "quoteExactInputSingle",
          args: [{ poolKey: key, zeroForOne: zeroForOne(key, c.quote, isBuy), exactAmount: amountIn, hookData: "0x" }],
        });
        if (id === reqId.current) setQuote({ key: k, out: result[0], error: null });
      } catch (e) {
        if (id !== reqId.current) return;
        const raw = JSON.stringify(e, (_k, v) => (typeof v === "bigint" ? v.toString() : v));
        setQuote({ key: k, out: null, error: raw.includes(SNIPE) ? t("Anti-sniper rule: at most 1% of the supply per transaction in the first 2 minutes.") : t("This amount cannot be traded right now.") });
      }
    }, 220);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [side, amountIn, key, pub, c.quote, now - (now % 6)]);

  const out = quote && quote.key === `${side}:${amountIn}` ? quote.out : null;
  const minOut = out !== null ? withSlippage(out, slip) : null;
  const outDec = isBuy ? 18 : qDec;
  const inUsd = isBuy ? units(amountIn, qDec) * usdPerQuote : units(amountIn, 18) * c.priceUsd;
  const outUsd = out === null ? null : isBuy ? units(out, 18) * c.priceUsd : units(out, qDec) * usdPerQuote;

  const quick = isBuy ? (native ? ["0.1", "0.5", "1"] : ["10", "50", "100"]) : ["25%", "50%", "75%"];
  const setQuick = (q: string) => {
    if (q === "max" || q.endsWith("%")) {
      if (spendable === null) return w.openModal();
      const part = q === "max" ? spendable : (spendable * BigInt(parseInt(q))) / 100n;
      setText(trim(formatUnits(part, inDec), isBuy ? 6 : 2));
    } else setText(q);
  };

  const snipeWindow = c.antiSnipe && now > 0 && now - Number(c.createdAt) < 120;
  const short = spendable !== null && amountIn > 0n && amountIn > (isBuy && native ? have! : spendable);
  const label = !address
    ? t("Connect wallet")
    : amountIn === 0n
      ? t("Enter an amount")
      : short
        ? t("Not enough {s}", { s: isBuy ? c.quoteSymbol : `$${c.symbol}` })
        : stage === "approve"
          ? t("Approving…")
          : stage === "permit"
            ? t("Sign in wallet…")
            : isBuy
              ? t("Buy {s}", { s: `$${c.symbol}` })
              : t("Sell {s}", { s: `$${c.symbol}` });

  async function submit() {
    if (!address) return w.openModal();
    if (amountIn === 0n || minOut === null || short) return;
    const tokenIn = (isBuy ? c.quote : c.address) as Hex;
    const erc20In = !(isBuy && native);
    try {
      let permit: Permit | undefined;
      if (erc20In) {
        const ok = await allow(tokenIn, isBuy ? c.quoteSymbol : `$${c.symbol}`, amountIn);
        if (!ok) return setStage("");
        permit = ok.permit;
      }
      setStage("swap");
      const call = buildSwap({ key, quote: c.quote, isBuy, amountIn, minOut, deadline: BigInt(chainNow() + 1200), permit });
      const outText = isBuy ? `${fmtTokens(out)} $${c.symbol}` : fmtAmount(units(out, qDec), c.quoteSymbol);
      const r = await tx.run(
        isBuy ? t("Buy {s}", { s: `$${c.symbol}` }) : t("Sell {s}", { s: `$${c.symbol}` }),
        (cl) => cl.sendTransaction({ account: cl.account!, chain: xlayer, to: call.to, data: call.data, value: call.value }),
        t("Received about {x}", { x: outText }),
      );
      if (r) {
        setText("");
        void reload();
        setTimeout(() => void reload(), 2500);
      }
    } catch (e) {
      toast({ kind: "fail", title: t("Trade failed"), text: errorText(e) });
    } finally {
      setStage("");
    }
  }

  return (
    <div className="a-ticket">
      <div className="a-side" role="group" aria-label={t("Side")}>
        <button type="button" data-side="buy" aria-pressed={isBuy} onClick={() => { setSide("buy"); setText(""); }}>{t("Buy")}</button>
        <button type="button" data-side="sell" aria-pressed={!isBuy} onClick={() => { setSide("sell"); setText(""); }}>{t("Sell")}</button>
      </div>

      <div className="a-amount">
        <div className="a-amount-top">
          <span>{isBuy ? t("You pay") : t("You sell")}</span>
          <button type="button" onClick={() => setQuick("max")} title={t("Use all")}>
            {t("Balance")} {have === null ? "–" : isBuy ? fmtAmount(units(have, qDec)) : fmtTokens(have)}
          </button>
        </div>
        <div className="a-amount-row">
          <input inputMode="decimal" autoComplete="off" spellCheck={false} placeholder="0" aria-label={t("Amount")} value={text} onChange={(e) => { if (/^\d*[.,]?\d*$/.test(e.target.value)) setText(e.target.value); }} />
          <span className="a-unit">{isBuy ? <QuoteLogo symbol={c.quoteSymbol} /> : <Avatar src={c.image} size={22} />}{isBuy ? c.quoteSymbol : c.symbol}</span>
        </div>
        <div className="a-amount-top"><span className="a-mono">{amountIn > 0n ? `≈ ${usd(inUsd, { compact: false })}` : " "}</span></div>
      </div>
      <div className="a-quick">
        {quick.map((q) => <button key={q} type="button" onClick={() => setQuick(q)}>{q}{isBuy ? "" : ""}</button>)}
        <button type="button" onClick={() => setQuick("max")}>{t("Max")}</button>
      </div>

      <dl className="a-lines">
        <div>
          <dt>{t("You receive")}</dt>
          <dd>
            <span className="a-swap" key={out === null ? "n" : "y"}>
              {amountIn === 0n ? "–" : out === null ? (quote?.error ? "–" : <i className="a-spin" style={{ width: 12, height: 12 }} />) : isBuy ? `${fmtTokens(out)} ${c.symbol}` : fmtAmount(units(out, outDec), c.quoteSymbol)}
            </span>
            {outUsd !== null && amountIn > 0n ? <span className="a-mute"> · {usd(outUsd, { compact: false })}</span> : null}
          </dd>
        </div>
        <div><dt>{t("Minimum")}<Tip text={t("If the price moves and you would get less than this, the trade is cancelled.")} /></dt><dd>{minOut === null || amountIn === 0n ? "–" : isBuy ? `${fmtTokens(minOut)} ${c.symbol}` : fmtAmount(units(minOut, outDec), c.quoteSymbol)}</dd></div>
        <div><dt>{t("Trade tax")}<Tip text={t("Fixed at launch. Taken in {q}, never in the coin, and already included in the amounts shown.", { q: c.quoteSymbol })} /></dt><dd>{bps(c.taxBps)}</dd></div>
        <div>
          <dt>{t("Slippage")}</dt>
          <dd className="a-row" style={{ gap: 4, justifyContent: "flex-end" }}>
            {[100, 300, 500].map((s) => (
              <button key={s} type="button" className="a-pill a-mono" data-tone={slip === s ? "ink" : undefined} aria-pressed={slip === s} onClick={() => setSlip(s)}>{s / 100}%</button>
            ))}
          </dd>
        </div>
      </dl>

      {quote?.error && amountIn > 0n ? <p className="a-hint" data-err>{quote.error}</p> : null}
      {snipeWindow && !quote?.error ? <p className="a-hint"><Ic n="shield" /> {t("First 2 minutes: one transaction can buy at most 1% of the supply.")}</p> : null}

      <Btn kind={!address ? "dark" : isBuy ? "buy" : "sell"} size="l" block step={stage === "swap" || stage === "approve" ? tx.step : "idle"} busy={stage === "permit"} disabled={!!address && (amountIn === 0n || short || (out === null && amountIn > 0n))} onClick={() => void submit()}>
        {label}
      </Btn>
    </div>
  );
}

export const trim = (s: string, dp: number) => {
  const [a, b = ""] = s.split(".");
  const f = b.slice(0, dp).replace(/0+$/, "");
  return f ? `${a}.${f}` : a!;
};
