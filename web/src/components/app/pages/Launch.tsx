"use client";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { parseEventLogs, parseUnits, type Hex } from "viem";
import { api, useApi } from "@/lib/app/api";
import { erc20Abi, launcherAbi, NATIVE } from "@/lib/app/chain";
import { amount as fmtAmount, bps, price, units, usd } from "@/lib/app/format";
import { useT } from "@/lib/app/i18n";
import { MEME_QUOTES, memeQuote, STOCK_QUOTES, stockQuote, tokenQuote } from "@/lib/app/quotes";
import type { Stats, Terms } from "@/lib/app/types";
import { Ic } from "../icons";
import { toast } from "../toast";
import { Avatar, Btn, Modal, QuoteLogo, Spark, Switch, Tip } from "../ui";
import { errorText, useWallet, xlayer } from "../wallet";

const bytes = (s: string) => new TextEncoder().encode(s).length;
const CATS = ["meme", "ai", "defi", "other"] as const;
type Step = "wait" | "on" | "done" | "fail";

/** A short burst of confetti in the brand colours, once, when the coin goes live. */
function burst(el: HTMLElement | null) {
  if (!el || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const colors = ["#C8F24C", "#EE7328", "#17120F", "#FFB85E"];
  for (let i = 0; i < 26; i++) {
    const p = document.createElement("i");
    p.style.background = colors[i % colors.length]!;
    el.appendChild(p);
    const a = (i / 26) * Math.PI * 2 + Math.random() * 0.5;
    const dist = 70 + Math.random() * 120;
    p.animate(
      [
        { transform: "translate(0,0) rotate(0deg) scale(1)", opacity: 1 },
        { transform: `translate(${Math.cos(a) * dist}px, ${Math.sin(a) * dist - 30}px) rotate(${Math.random() * 540}deg) scale(.6)`, opacity: 1, offset: 0.7 },
        { transform: `translate(${Math.cos(a) * dist * 1.1}px, ${Math.sin(a) * dist + 60}px) rotate(${Math.random() * 720}deg) scale(.3)`, opacity: 0 },
      ],
      { duration: 900 + Math.random() * 500, easing: "cubic-bezier(.23,1,.32,1)", fill: "forwards" },
    ).onfinish = () => p.remove();
  }
}

export function Launch() {
  const t = useT();
  const router = useRouter();
  const w = useWallet();
  const { pub, d, address } = w;
  const { data: terms } = useApi<Terms>("/terms", 30000);
  const { data: stats } = useApi<Stats>("/stats", 30000);

  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [over, setOver] = useState(false);
  const [name, setName] = useState("");
  const [symbol, setSymbol] = useState("");
  const [description, setDescription] = useState("");
  const [category, setCategory] = useState<(typeof CATS)[number]>("meme");
  const [links, setLinks] = useState({ website: "", x: "", telegram: "" });
  const [dividend, setDividend] = useState(false);
  const [holderPct, setHolderPct] = useState(50);
  const [burnPct, setBurnPct] = useState(0);
  const [pair, setPair] = useState("okb"); // "okb", "usdc", or the address of a stock token or a meme coin
  const [tier, setTier] = useState<0 | 1>(0);
  const [tax, setTax] = useState(3);
  const [antiSnipe, setAntiSnipe] = useState(true);
  const [firstBuy, setFirstBuy] = useState("");
  const [touched, setTouched] = useState(false);
  const [open, setOpen] = useState(false);
  const [steps, setSteps] = useState<Step[]>(["wait", "wait", "wait", "wait"]);
  const [failure, setFailure] = useState<string | null>(null);
  const [live, setLive] = useState<Hex | null>(null);
  const burstRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!file) return setPreview(null);
    const url = URL.createObjectURL(file);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);

  // a link from the landing (/app/launch?pair=0x…) opens the form with that pair chosen, if the launcher allows it
  const asked = useRef(false);
  useEffect(() => {
    if (asked.current || !terms) return;
    asked.current = true;
    const want = tokenQuote(new URLSearchParams(window.location.search).get("pair"));
    if (want && terms.quotes.some((q) => q.enabled && q.quote.toLowerCase() === want.address)) setPair(want.address);
  }, [terms]);

  const usdc = pair === "usdc";
  const stock = stockQuote(pair), meme = memeQuote(pair), token = stock ?? meme;
  const quote = token ? (token.address as Hex) : usdc ? d.usdc : NATIVE;
  const erc20 = quote !== NATIVE;
  const sym = token ? token.symbol : usdc ? "USDC" : "OKB";
  const dec = usdc ? 6 : 18;
  const okb = stats?.okbUsd ?? 0;
  const cfg = terms?.quotes.find((q) => q.quote.toLowerCase() === quote.toLowerCase());
  const k = token ? (cfg?.usd ?? 0) : usdc ? 1 : okb;
  // stock and meme pairs the launcher allows right now, with their live prices (none allowed = the choice is not shown)
  const openNow = <Q extends { address: string }>(list: readonly Q[]) => list.flatMap((s) => {
    const q = terms?.quotes.find((x) => x.quote.toLowerCase() === s.address && x.enabled);
    return q ? [{ ...s, usd: q.usd ?? 0 }] : [];
  });
  const stocks = openNow(STOCK_QUOTES), memes = openNow(MEME_QUOTES);
  const mcaps = [units(cfg?.mcapLow, dec), units(cfg?.mcapHigh, dec)];
  const caps = [units(cfg?.firstBuyLow, dec), units(cfg?.firstBuyHigh, dec)];
  const mcap = mcaps[tier] ?? 0, cap = caps[tier] ?? 0;
  const platform = (terms?.platformShareBps ?? 0) / 100;
  const rest = 100 - platform;
  const holders = dividend ? (rest * holderPct) / 100 : 0;
  const burn = dividend ? (rest * burnPct) / 100 : 0;
  const creator = rest - holders - burn;
  const fb = Number(firstBuy.replace(",", ".")) || 0;
  const fbShare = fb > 0 && mcap > 0 ? (fb / (mcap + fb)) * 100 : 0;

  const errs = {
    image: !file ? t("Add an image") : file.size > 5 * 1024 * 1024 ? t("The image is larger than 5 MB") : "",
    name: !name.trim() ? t("Give your coin a name") : bytes(name.trim()) > 32 ? t("At most 32 characters") : "",
    symbol: !symbol.trim() ? t("Add a ticker") : bytes(symbol.trim()) > 10 ? t("At most 10 characters") : "",
    firstBuy: fb > cap + 1e-12 ? t("At most {x} for this market cap", { x: fmtAmount(cap, sym) }) : "",
    split: dividend && holderPct + burnPct > 100 ? t("Holders and burn together cannot pass 100%") : "",
  };
  const firstError = Object.values(errs).find(Boolean) ?? "";
  const show = (e: string) => (touched && e ? e : "");

  const pick = (f: File | undefined | null) => {
    if (!f) return;
    if (!/^image\/(png|jpeg|webp|gif)$/.test(f.type)) return toast({ kind: "fail", title: t("Use a PNG, JPG, WEBP or GIF image") });
    setFile(f);
  };
  const setStep = (i: number, s: Step) => setSteps((p) => p.map((x, n) => (n === i ? s : x)));

  async function launch() {
    setTouched(true);
    if (firstError) return toast({ kind: "fail", title: t("Check the form"), text: firstError });
    if (!address) return w.openModal();
    if (terms?.paused) return toast({ kind: "fail", title: t("New launches are paused right now") });
    setOpen(true);
    setFailure(null);
    setLive(null);
    setSteps(["on", "wait", "wait", "wait"]);
    let at = 0;
    try {
      // 1) image
      const fd = new FormData();
      fd.append("image", file!);
      const up = await api<{ image: string }>("/upload", { method: "POST", body: fd });
      setStep(0, "done");
      // 2) details -> a content-addressed link that goes on chain
      at = 1; setStep(1, "on");
      const meta = await api<{ uri: string }>("/metadata", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ name: name.trim(), symbol: symbol.trim(), description: description.trim(), category, image: up.image, links: { ...links, website: links.website.trim() && !/^https?:\/\//i.test(links.website.trim()) ? `https://${links.website.trim()}` : links.website.trim() } }),
      });
      setStep(1, "done");
      // 3) the wallet
      at = 2; setStep(2, "on");
      const cl = await w.signer();
      if (!cl) throw new Error(t("Connect a wallet"));
      const first = fb > 0 ? parseUnits(String(fb) as `${number}`, dec) : 0n;
      if (erc20 && first > 0n) {
        const allowance = await pub.readContract({ abi: erc20Abi, address: quote, functionName: "allowance", args: [address, d.launcher] });
        if (allowance < first) {
          const h = await cl.writeContract({ account: cl.account!, chain: xlayer, abi: erc20Abi, address: quote, functionName: "approve", args: [d.launcher, first] });
          await pub.waitForTransactionReceipt({ hash: h, pollingInterval: 700 });
        }
      }
      const args = [{ name: name.trim(), symbol: symbol.trim(), metadataURI: meta.uri, quote, tier, taxBps: tax * 100, dividend, holderBps: dividend ? holderPct * 100 : 0, burnBps: dividend ? burnPct * 100 : 0, antiSnipe, firstBuy: first }] as const;
      const value = erc20 ? 0n : first;
      await pub.simulateContract({ account: cl.account!, abi: launcherAbi, address: d.launcher, functionName: "launch", args, value });
      const hash = await cl.writeContract({ account: cl.account!, chain: xlayer, abi: launcherAbi, address: d.launcher, functionName: "launch", args, value });
      setStep(2, "done");
      // 4) the block
      at = 3; setStep(3, "on");
      const receipt = await pub.waitForTransactionReceipt({ hash, pollingInterval: 700 });
      if (receipt.status !== "success") throw new Error(t("The transaction was reverted"));
      const [log] = parseEventLogs({ abi: launcherAbi, eventName: "Launched", logs: receipt.logs });
      setStep(3, "done");
      setLive(log?.args.token ?? null);
      setTimeout(() => burst(burstRef.current), 80);
    } catch (e) {
      setStep(at, "fail");
      setFailure(errorText(e));
    }
  }

  const busy = open && !live && !failure;
  const stepText = [
    [t("Upload the image"), t("Stored by CAISSON, addressed by its content")],
    [t("Save the details"), t("Name, ticker and links, fixed once launched")],
    [t("Confirm in your wallet"), erc20 && fb > 0 ? t("Approve {q}, then launch", { q: sym }) : t("One transaction, gas only")],
    [t("Your coin goes live"), t("In a locked Uniswap v4 pool on X Layer")],
  ];

  return (
    <div className="a-page">
      <div className="a-pagehead">
        <div>
          <h1 className="a-h1">{t("Launch a coin")}</h1>
          <p className="a-sub">{t("Free to launch: you only pay gas. One confirmation and your coin trades on Uniswap v4 with its liquidity locked.")}</p>
        </div>
        <span className="a-pill" data-tone="lime"><Ic n="bolt" />{t("Gas is about $0.001 on X Layer")}</span>
      </div>

      <div className="a-launch">
        <form className="a-form" onSubmit={(e) => { e.preventDefault(); void launch(); }}>
          <fieldset className="a-fs" style={{ border: 0, margin: 0 }}>
            <div className="a-fs-head"><h2 className="a-h2">{t("The coin")}</h2></div>
            <div className="a-two" data-cols="media">
              <label className="a-drop" data-over={over || undefined} onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)} onDrop={(e) => { e.preventDefault(); setOver(false); pick(e.dataTransfer.files?.[0]); }}>
                <input type="file" accept="image/png,image/jpeg,image/webp,image/gif" aria-label={t("Coin image")} onChange={(e) => pick(e.target.files?.[0])} />
                {preview ? <img src={preview} alt="" /> : <Ic n="image" className="a-mute" />}
                <b style={{ fontWeight: 600, fontSize: 13.5 }}>{preview ? t("Change image") : t("Drop an image or click")}</b>
                <span className="a-hint" data-err={show(errs.image) ? "" : undefined}>{show(errs.image) || t("PNG, JPG, WEBP or GIF, 5 MB max")}</span>
              </label>
              <div style={{ display: "grid", gap: 14, alignContent: "start" }}>
                <div className="a-two">
                  <label className="a-field">
                    <span className="a-label">{t("Name")}<small>{bytes(name)}/32</small></span>
                    <input className="a-input" value={name} maxLength={32} placeholder={t("Silver Horn")} aria-invalid={!!show(errs.name)} onChange={(e) => setName(e.target.value)} />
                    {show(errs.name) ? <span className="a-hint" data-err>{errs.name}</span> : null}
                  </label>
                  <label className="a-field">
                    <span className="a-label">{t("Ticker")}<small>{bytes(symbol)}/10</small></span>
                    <span className="a-inwrap"><span className="a-pre a-mono">$</span><input className="a-input a-mono" value={symbol} maxLength={10} placeholder="HORN" aria-invalid={!!show(errs.symbol)} onChange={(e) => setSymbol(e.target.value.replace(/[\s$]/g, "").toUpperCase())} /></span>
                    {show(errs.symbol) ? <span className="a-hint" data-err>{errs.symbol}</span> : null}
                  </label>
                </div>
                <label className="a-field">
                  <span className="a-label">{t("Description")}<small>{description.length}/280</small></span>
                  <textarea className="a-input" value={description} maxLength={280} placeholder={t("What is it about?")} onChange={(e) => setDescription(e.target.value)} />
                </label>
              </div>
            </div>
            <div className="a-field">
              <span className="a-label">{t("Category")}</span>
              <div className="a-row" style={{ flexWrap: "wrap" }}>
                {CATS.map((c) => (
                  <button key={c} type="button" className="a-pill" style={{ height: 34, padding: "0 14px", fontSize: 13.5 }} data-tone={category === c ? "ink" : undefined} aria-pressed={category === c} onClick={() => setCategory(c)}>
                    {t(c === "meme" ? "Meme" : c === "ai" ? "AI" : c === "defi" ? "DeFi" : "Other")}
                  </button>
                ))}
              </div>
            </div>
            <div className="a-two" data-cols="3">
              {(["website", "x", "telegram"] as const).map((key) => (
                <label key={key} className="a-field">
                  <span className="a-label">{key === "website" ? t("Website") : key === "x" ? "X" : "Telegram"}<small>{t("optional")}</small></span>
                  <span className="a-inwrap">
                    <span className="a-pre"><Ic n={key === "website" ? "globe" : key === "x" ? "xlogo" : "tg"} /></span>
                    <input className="a-input" value={links[key]} placeholder={key === "website" ? "https://" : "@handle"} onChange={(e) => setLinks({ ...links, [key]: e.target.value })} />
                  </span>
                </label>
              ))}
            </div>
            <p className="a-hint">{t("Name, ticker and image are written on X Layer and can never change. Links and description can be updated later in Creator Center.")}</p>
          </fieldset>

          <fieldset className="a-fs" style={{ border: 0, margin: 0 }}>
            <div className="a-fs-head"><h2 className="a-h2">{t("Who the trade tax pays")}</h2></div>
            <div className="a-opts">
              <button type="button" className="a-opt" aria-pressed={!dividend} onClick={() => setDividend(false)}>
                <b><Ic n="user" />{t("Standard coin")}</b>
                <span>{platform > 0 ? t("{p} of the trade tax is paid to you, the creator.", { p: `${rest}%` }) : t("The whole trade tax is paid to you, the creator.")}</span>
              </button>
              <button type="button" className="a-opt" aria-pressed={dividend} onClick={() => setDividend(true)}>
                <b><Ic n="gift" />{t("Dividend coin")}</b>
                <span>{t("Holders share the tax, paid in {q}. You choose the split.", { q: sym })}</span>
              </button>
            </div>
            {dividend ? (
              <div style={{ display: "grid", gap: 12 }}>
                <div className="a-range">
                  <span>{t("Holders")}</span>
                  <input type="range" data-k="holders" min={0} max={100} step={5} value={holderPct} aria-label={t("Holders share")} style={{ "--v": `${holderPct}%` } as CSSProperties} onChange={(e) => { const v = Math.max(5, Number(e.target.value)); setHolderPct(v); if (v + burnPct > 100) setBurnPct(100 - v); }} />
                  <output>{holderPct}%</output>
                </div>
                <div className="a-range">
                  <span className="a-row" style={{ gap: 5 }}>{t("Buyback, burn")}<Tip text={t("This part buys the coin back from the pool and burns it. CAISSON's keeper runs it.")} /></span>
                  <input type="range" data-k="burn" min={0} max={100} step={5} value={burnPct} disabled={holderPct === 100} aria-label={t("Buyback and burn share")} style={{ "--v": `${burnPct}%`, "--lim": `${100 - holderPct}%` } as CSSProperties} onChange={(e) => setBurnPct(Math.min(100 - holderPct, Number(e.target.value)))} />
                  <output>{burnPct}%</output>
                </div>
                <div className="a-range"><span>{t("You (creator)")}</span><div className="a-range-bar" style={{ "--v": `${100 - holderPct - burnPct}%` } as CSSProperties} /><output>{100 - holderPct - burnPct}%</output></div>
              </div>
            ) : null}
            <div className="a-field">
              <span className="a-label">{t("Trade tax")}<Tip text={t("Taken on every buy and sell, in {q}, never in your coin. It can never be changed after launch.", { q: sym })} /></span>
              <div className="a-taxes">{[1, 2, 3, 4, 5].map((n) => <button key={n} type="button" aria-pressed={tax === n} onClick={() => setTax(n)}>{n}%</button>)}</div>
            </div>
            <div style={{ display: "grid", gap: 9 }}>
              <div className="a-split">
                <i data-k="creator" style={{ flexGrow: creator }} /><i data-k="holders" style={{ flexGrow: holders }} /><i data-k="burn" style={{ flexGrow: burn }} /><i data-k="platform" style={{ flexGrow: platform }} />
              </div>
              <div className="a-row" style={{ flexWrap: "wrap", gap: "4px 16px", fontSize: 12.5 }}>
                <span className="a-row" style={{ gap: 6 }}><i style={{ width: 9, height: 9, borderRadius: 3, background: "var(--a-ink)" }} />{t("You")} <b className="a-mono">{((tax * creator) / 100).toFixed(2)}%</b></span>
                {holders > 0 ? <span className="a-row" style={{ gap: 6 }}><i style={{ width: 9, height: 9, borderRadius: 3, background: "var(--a-lime)" }} />{t("Holders")} <b className="a-mono">{((tax * holders) / 100).toFixed(2)}%</b></span> : null}
                {burn > 0 ? <span className="a-row" style={{ gap: 6 }}><i style={{ width: 9, height: 9, borderRadius: 3, background: "var(--a-orange)" }} />{t("Burn")} <b className="a-mono">{((tax * burn) / 100).toFixed(2)}%</b></span> : null}
                <span className="a-row" style={{ gap: 6 }}><i style={{ width: 9, height: 9, borderRadius: 3, background: "#B9ADA3" }} />CAISSON <b className="a-mono">{((tax * platform) / 100).toFixed(2)}%</b></span>
                <span className="a-mute">{t("of every trade")}</span>
              </div>
            </div>
          </fieldset>

          <fieldset className="a-fs" style={{ border: 0, margin: 0 }}>
            <div className="a-fs-head"><h2 className="a-h2">{t("The market")}</h2></div>
            <div className="a-field">
              <span className="a-label">{t("Priced in")}</span>
              <div className="a-opts" data-n3={!!stocks.length !== !!memes.length ? "" : undefined}>
                <button type="button" className="a-opt" aria-pressed={pair === "okb"} onClick={() => { setPair("okb"); setFirstBuy(""); }}>
                  <b><QuoteLogo symbol="OKB" />OKB</b><span>{t("X Layer's own coin. Buyers need nothing else.")}</span>
                </button>
                <button type="button" className="a-opt" aria-pressed={usdc} onClick={() => { setPair("usdc"); setFirstBuy(""); }}>
                  <b><QuoteLogo symbol="USDC" />USDC</b><span>{t("A dollar price. You and holders are paid in USDC.")}</span>
                </button>
                {stocks.length ? (
                  <button type="button" className="a-opt" aria-pressed={!!stock} onClick={() => { if (!stock) { setPair(stocks[0]!.address); setFirstBuy(""); } }}>
                    <b><span className="a-qstack">{stocks.slice(0, 3).map((s) => <QuoteLogo key={s.address} symbol={s.symbol} />)}</span>{t("A stock")}</b><span>{t("Pair your coin with a tokenised stock. You and holders are paid in it.")}</span>
                  </button>
                ) : null}
                {memes.length ? (
                  <button type="button" className="a-opt" aria-pressed={!!meme} onClick={() => { if (!meme) { setPair(memes[0]!.address); setFirstBuy(""); } }}>
                    <b><span className="a-qstack">{memes.slice(0, 3).map((s) => <QuoteLogo key={s.address} symbol={s.symbol} />)}</span>{t("A meme coin")}</b><span>{t("Pair your coin with a meme coin of X Layer. You and holders are paid in it.")}</span>
                  </button>
                ) : null}
              </div>
              {stock ? (
                <>
                  <div className="a-stocks" role="group" aria-label={t("A stock")}>
                    {stocks.map((s) => (
                      <button key={s.address} type="button" aria-pressed={stock.address === s.address} onClick={() => { setPair(s.address); setFirstBuy(""); }}>
                        <QuoteLogo symbol={s.symbol} /><b>{s.name}</b><small className="a-mono">{s.usd ? usd(s.usd, { compact: false }) : s.symbol}</small>
                      </button>
                    ))}
                  </div>
                  <p className="a-hint">{t("Buyers can still pay with OKB: it is swapped into {q} on the way in. {q} is a token issued by a third party, not by CAISSON; its issuer decides who may hold it and can pause or freeze it.", { q: stock.symbol })}</p>
                </>
              ) : null}
              {meme ? (
                <>
                  <div className="a-stocks" role="group" aria-label={t("A meme coin")}>
                    {memes.map((s) => (
                      <button key={s.address} type="button" aria-pressed={meme.address === s.address} onClick={() => { setPair(s.address); setFirstBuy(""); }}>
                        <QuoteLogo symbol={s.symbol} /><b>{s.symbol}</b><small className="a-mono">{s.usd ? price(s.usd) : s.name}</small>
                      </button>
                    ))}
                  </div>
                  <p className="a-hint">{t("Buyers can still pay with OKB: it is swapped into {q} on the way in. {q} is made by others, not by CAISSON. Its price can rise or fall fast, and your coin's dollar price moves with it.", { q: meme.symbol })} {t("The {q} pool keeps about {p}% each time OKB is swapped into it or back.", { q: meme.symbol, p: meme.poolFee })}</p>
                </>
              ) : null}
            </div>
            <div className="a-field">
              <span className="a-label">{t("Opening market cap")}<Tip text={t("The price your coin starts at, for the whole 1,000,000,000 supply. A lower start means early buyers move the price more.")} /></span>
              <div className="a-opts">
                {[0, 1].map((n) => (
                  <button key={n} type="button" className="a-opt" aria-pressed={tier === n} onClick={() => { setTier(n as 0 | 1); setFirstBuy(""); }}>
                    <b className="a-mono">{mcaps[n] ? usd(mcaps[n]! * k) : "…"}</b>
                    <span className="a-mono">{mcaps[n] ? fmtAmount(mcaps[n]!, sym) : " "}</span>
                  </button>
                ))}
              </div>
            </div>
            <div className="a-switchrow">
              <span className="a-avatar" style={{ "--s": "40px", background: "#fff" } as CSSProperties}><Ic n="shield" /></span>
              <div><b>{t("Anti-sniper rule")}</b><span>{t("For the first 2 minutes, one transaction can buy at most 1% of the supply.")}</span></div>
              <Switch on={antiSnipe} onChange={setAntiSnipe} label={t("Anti-sniper rule")} />
            </div>
            <div className="a-field">
              <span className="a-label">{t("Your first buy")}<small>{t("optional, max {x}", { x: fmtAmount(cap, sym) })}</small></span>
              <div className="a-two" style={{ gridTemplateColumns: "minmax(0,1fr) auto" }}>
                <span className="a-inwrap">
                  <span className="a-pre"><QuoteLogo symbol={sym} /></span>
                  <input className="a-input a-mono" inputMode="decimal" value={firstBuy} placeholder="0" aria-invalid={!!errs.firstBuy} onChange={(e) => { if (/^\d*[.,]?\d*$/.test(e.target.value)) setFirstBuy(e.target.value); }} />
                  <span className="a-post a-mono a-mute" style={{ fontSize: 12.5, paddingRight: 8 }}>{fbShare ? `≈ ${fbShare.toFixed(2)}% ${t("of supply")}` : sym}</span>
                </span>
                <div className="a-row">
                  {[0.25, 0.5, 1].map((p) => <button key={p} type="button" className="a-pill a-mono" style={{ height: 46, padding: "0 12px", borderRadius: 12 }} onClick={() => setFirstBuy(String(Number((cap * p).toFixed(usdc ? 2 : 4))))}>{p === 1 ? t("Max") : `${p * 100}%`}</button>)}
                </div>
              </div>
              <span className="a-hint" data-err={errs.firstBuy ? "" : undefined}>{errs.firstBuy || t("Bought inside the launch transaction, before anyone else and without tax. Leave empty and launching costs only gas.")}</span>
            </div>
          </fieldset>
        </form>

        <aside className="a-preview">
          <div className="a-previewcard">
            <span className="a-eyebrow">{t("Live preview")}</span>
            <div className="a-card">
              <div className="a-card-top">
                <Avatar src={preview} size={52} />
                <div className="a-card-name">
                  <b className="a-trunc">{name.trim() || t("Your coin")}</b>
                  <span className="a-row" style={{ gap: 5 }}><QuoteLogo symbol={sym} />${symbol || "TICKER"}</span>
                </div>
                <span className="a-pill" data-tone="up">{t("New")}</span>
              </div>
              <div className="a-card-mid">
                <div><span className="a-k">{t("Market cap")}</span><span className="a-big">{mcap ? usd(mcap * k) : "…"}</span></div>
                <Spark data={[1, 1.02, 1.01, 1.05, 1.04, 1.09, 1.08, 1.14]} up fill />
              </div>
              <div className="a-card-foot">
                {dividend ? <span className="a-pill" data-tone="lime"><Ic n="gift" />{t("Dividend")}</span> : null}
                {antiSnipe ? <span className="a-pill"><Ic n="shield" />{t("Anti-sniper")}</span> : null}
                <span className="a-pill a-mono" data-tone="line">{t("Tax")} {tax}%</span>
              </div>
            </div>
            <dl className="a-lines" style={{ color: "#F3EAE2" }}>
              <div><dt style={{ color: "rgba(243,234,226,.6)" }}>{t("Launch fee")}</dt><dd>{t("None, gas only")}</dd></div>
              <div><dt style={{ color: "rgba(243,234,226,.6)" }}>{t("You earn")}</dt><dd>{((tax * creator) / 100).toFixed(2)}% {t("of every trade, in {q}", { q: sym })}</dd></div>
              <div><dt style={{ color: "rgba(243,234,226,.6)" }}>{t("If it trades $10K a day")}</dt><dd>≈ {usd(tax * creator)} {t("a day for you")}</dd></div>
              <div><dt style={{ color: "rgba(243,234,226,.6)" }}>{t("Liquidity")}</dt><dd>{t("Locked forever")}</dd></div>
              <div><dt style={{ color: "rgba(243,234,226,.6)" }}>{t("Supply")}</dt><dd>1,000,000,000</dd></div>
            </dl>
            <Btn kind="primary" size="l" block icon="rocket" busy={busy} onClick={() => void launch()}>{address ? t("Launch coin") : t("Connect wallet to launch")}</Btn>
            {touched && firstError ? <p className="a-hint" style={{ color: "#FF9B9E" }}>{firstError}</p> : null}
          </div>
          <div className="a-panel">
            <div className="a-panel-body" style={{ paddingTop: 14, display: "grid", gap: 8 }}>
              <div className="a-row" style={{ justifyContent: "space-between" }}>
                <b style={{ fontWeight: 620 }}>{t("Terms right now")}</b>
                <a className="a-link" href="/app/terms" style={{ fontSize: 12.5 }}>{t("See history")}</a>
              </div>
              <p className="a-hint">
                {t("CAISSON takes {p} of the trade tax on coins launched now. That share is locked into your coin at launch and can never rise for it.", { p: bps(terms?.platformShareBps ?? 0) })}
                {terms?.scheduled ? ` ${t("From {d} new launches pay {p}.", { d: new Date(Number(terms.scheduled.effectiveAt) * 1000).toLocaleString(), p: bps(terms.scheduled.bps) })}` : ""}
              </p>
            </div>
          </div>
        </aside>
      </div>

      <Modal open={open} onClose={() => { if (!busy) setOpen(false); }} title={live ? t("Your coin is live") : failure ? t("Launch stopped") : t("Launching {s}", { s: `$${symbol}` })} width={440}>
        <div style={{ display: "grid", gap: 18, position: "relative" }}>
          <div className="a-burst" ref={burstRef} />
          <div className="a-row" style={{ gap: 12 }}>
            <Avatar src={preview} size={56} />
            <div><b style={{ fontWeight: 660, fontSize: 17 }}>{name.trim()}</b><div className="a-mono a-mute">${symbol} · {sym} · {t("Tax")} {tax}%</div></div>
          </div>
          <div className="a-steps">
            {stepText.map(([title, sub], i) => (
              <div key={i} className="a-step" data-state={steps[i]}>
                <span className="a-step-dot">{steps[i] === "done" ? <Ic n="check" className="a-done" /> : steps[i] === "on" ? <i className="a-spin" style={{ width: 12, height: 12 }} /> : steps[i] === "fail" ? <Ic n="x" /> : i + 1}</span>
                <div><b>{title}</b><span>{steps[i] === "fail" && failure ? failure : sub}</span></div>
              </div>
            ))}
          </div>
          {live ? (
            <Btn kind="primary" size="l" block arrow onClick={() => router.push(`/app/coin/${live.toLowerCase()}`)}>{t("Open the coin page")}</Btn>
          ) : failure ? (
            <div className="a-two"><Btn kind="soft" block onClick={() => setOpen(false)}>{t("Back to the form")}</Btn><Btn kind="dark" block onClick={() => void launch()}>{t("Try again")}</Btn></div>
          ) : null}
        </div>
      </Modal>
    </div>
  );
}
