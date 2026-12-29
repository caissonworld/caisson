"use client";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState, type CSSProperties } from "react";
import { useApi } from "@/lib/app/api";
import { compact, short, usd } from "@/lib/app/format";
import { useT } from "@/lib/app/i18n";
import type { Coin, ScanResult } from "@/lib/app/types";
import { coinHref } from "../coin";
import { Ic } from "../icons";
import { ScanChecks, useScanLabels } from "../ScanView";
import { Addr, Avatar, Btn, Copy, Empty, Sk } from "../ui";

const ADDR = /^0x[0-9a-fA-F]{40}$/;
const RECENT = "caisson.scans";

function Ring({ r }: { r: ScanResult }) {
  const t = useT();
  const { pass, warn, unknown } = r.summary;
  const total = Math.max(1, pass + warn + unknown);
  const C = 2 * Math.PI * 52;
  const seg = (n: number) => (n / total) * C;
  let off = 0;
  const arc = (n: number, color: string) => {
    const el = <circle key={color} cx="60" cy="60" r="52" stroke={color} strokeDasharray={`${Math.max(0, seg(n) - (n ? 3 : 0))} ${C}`} strokeDashoffset={-off} />;
    off += seg(n);
    return el;
  };
  return (
    <div className="a-ring">
      <svg viewBox="0 0 120 120">
        <circle cx="60" cy="60" r="52" stroke="var(--a-soft2)" />
        {arc(warn, "#E08A1E")}
        {arc(unknown, "#B9ADA3")}
        {arc(pass, "var(--a-up)")}
      </svg>
      <div><b>{warn}</b><small>{t("to check")}</small></div>
    </div>
  );
}

function Report({ r }: { r: ScanResult }) {
  const t = useT();
  const L = useScanLabels();
  const m = r.market;
  const row = (label: string, value: React.ReactNode) => <div className="a-addr"><span>{label}</span><b className="a-mono" style={{ fontWeight: 540 }}>{value}</b></div>;
  return (
    <div className="a-scangrid">
      <div style={{ display: "grid", gap: 14 }}>
        <div className="a-panel">
          <div className="a-panel-body" style={{ paddingTop: 16, display: "grid", gap: 14 }}>
            <div className="a-row" style={{ gap: 14 }}>
              <Ring r={r} />
              <div style={{ display: "grid", gap: 6 }}>
                <b style={{ fontWeight: 680, fontSize: 19, letterSpacing: "-.02em" }}>{r.token.name ?? t("Unknown token")}</b>
                <span className="a-mono a-mute">{r.token.symbol ? `$${r.token.symbol}` : ""}</span>
                {r.caisson ? <Link href={coinHref(r.address)} className="a-pill" data-tone="lime"><Ic n="check" />{t("Launched on CAISSON")}</Link> : <span className="a-pill">{t("Not a CAISSON coin")}</span>}
              </div>
            </div>
            <div className="a-row" style={{ gap: 8, flexWrap: "wrap" }}>
              <span className="a-pill" data-tone="warn">{r.summary.warn} {L.status.warn}</span>
              <span className="a-pill">{r.summary.unknown} {L.status.unknown}</span>
              <span className="a-pill" data-tone="up">{r.summary.pass} {L.status.pass}</span>
            </div>
            <p className="a-hint">{t("Scan reports what it can find. A check that finds nothing is marked Unknown, not Pass: absence is not proof. This is information, not advice.")}</p>
          </div>
        </div>
        <div className="a-panel"><div className="a-panel-body" style={{ paddingTop: 8 }}>
          {row(t("Address"), <Copy text={r.address}><Addr a={r.address} /></Copy>)}
          {row(t("Price"), m.priceUsd === null ? "–" : usd(m.priceUsd))}
          {row(t("Fully diluted value"), usd(m.fdvUsd))}
          {row(t("Liquidity in pools"), usd(m.liquidityUsd))}
          {row(t("24h volume"), usd(m.volume24hUsd))}
          {row(t("Holders"), r.holders.count === null ? "–" : compact(r.holders.count))}
          {row(t("Top 10 holders"), r.holders.top10Pct === null ? "–" : `${r.holders.top10Pct.toFixed(1)}%`)}
        </div></div>
        {m.pools.length ? (
          <div className="a-panel">
            <div className="a-panel-head"><h2 className="a-h3">{t("Pools")}</h2></div>
            <div className="a-panel-body">
              {m.pools.slice(0, 5).map((p) => <div key={p.address} className="a-addr"><span className="a-trunc">{p.name}<small className="a-mute" style={{ display: "block" }}>{p.dex}</small></span><b className="a-mono" style={{ fontWeight: 540 }}>{usd(p.reserveUsd)}</b></div>)}
            </div>
          </div>
        ) : null}
        {r.lookalikes.length ? (
          <div className="a-panel">
            <div className="a-panel-head"><h2 className="a-h3">{t("Same ticker elsewhere")}</h2></div>
            <div className="a-panel-body">
              {r.lookalikes.slice(0, 6).map((l) => <div key={l.address} className="a-addr"><span>${l.symbol} <small className="a-mute">{l.source}</small></span><Link className="a-link a-mono" href={`/app/scan?a=${l.address}`}>{short(l.address)}</Link></div>)}
            </div>
          </div>
        ) : null}
      </div>
      <div className="a-panel"><div className="a-panel-body" style={{ paddingTop: 4 }}><ScanChecks r={r} /></div></div>
    </div>
  );
}

export function Scan() {
  const t = useT();
  const router = useRouter();
  const params = useSearchParams();
  const current = params.get("a") ?? "";
  const [text, setText] = useState(current);
  const [recent, setRecent] = useState<{ a: string; s: string }[]>([]);
  const valid = ADDR.test(current);
  const { data, error } = useApi<ScanResult>(valid ? `/scan/${current}` : null);
  const { data: coins } = useApi<Coin[]>("/coins?sort=trending&limit=4", 60000);

  useEffect(() => { setText(current); }, [current]);
  useEffect(() => {
    try { setRecent(JSON.parse(localStorage.getItem(RECENT) ?? "[]")); } catch { /* none */ }
  }, []);
  useEffect(() => {
    if (!data) return;
    setRecent((prev) => {
      const next = [{ a: data.address, s: data.token.symbol ?? "?" }, ...prev.filter((x) => x.a.toLowerCase() !== data.address.toLowerCase())].slice(0, 6);
      try { localStorage.setItem(RECENT, JSON.stringify(next)); } catch { /* private mode */ }
      return next;
    });
  }, [data]);

  const go = (a: string) => router.push(`/app/scan?a=${a.trim()}`);
  const bad = text.trim() !== "" && !ADDR.test(text.trim());
  return (
    <div className="a-page">
      <div className="a-pagehead">
        <div>
          <h1 className="a-h1">{t("Scan a token before you buy")}</h1>
          <p className="a-sub">{t("Paste any X Layer token address. Scan reads the contract, the pools and the holders, and tells you what it found.")}</p>
        </div>
      </div>
      <form style={{ display: "grid", gap: 8, maxWidth: 880 }} onSubmit={(e) => { e.preventDefault(); if (ADDR.test(text.trim())) go(text); }}>
        <div className="a-scanbox">
          <input value={text} placeholder="0x…" aria-label={t("Token address")} spellCheck={false} autoComplete="off" onChange={(e) => setText(e.target.value)} />
          <Btn kind="dark" type="submit" icon="shield" disabled={!ADDR.test(text.trim())}>{t("Scan")}</Btn>
        </div>
        {bad ? <span className="a-hint" data-err>{t("That is not a token address (0x followed by 40 characters).")}</span> : null}
        <div className="a-row" style={{ flexWrap: "wrap", gap: 6 }}>
          {recent.length ? <span className="a-hint">{t("Recent")}</span> : coins?.length ? <span className="a-hint">{t("Try")}</span> : null}
          {(recent.length ? recent : (coins ?? []).map((c) => ({ a: c.address, s: c.symbol }))).map((x) => (
            <button key={x.a} type="button" className="a-pill a-mono" data-tone="line" style={{ height: 28 }} onClick={() => go(x.a)}>${x.s} {short(x.a, 4, 4)}</button>
          ))}
        </div>
      </form>

      {!valid ? (
        <div className="a-cols" style={{ "--n": 3 } as CSSProperties}>
          {[
            ["shield", t("Contract"), t("Owner, upgradeable code, minting, pausing, wallet blocking, fee changes.")],
            ["lock", t("Liquidity"), t("How deep the pools are and whether the liquidity is locked or burned.")],
            ["user", t("Holders"), t("How many wallets hold it and how much the largest ones own.")],
          ].map(([icon, title, body]) => (
            <div key={title} className="a-soft" style={{ padding: 18, display: "grid", gap: 8 }}>
              <span className="a-avatar" style={{ "--s": "38px", background: "#fff" } as CSSProperties}><Ic n={icon!} /></span>
              <b style={{ fontWeight: 650 }}>{title}</b>
              <span className="a-sub" style={{ fontSize: 13.5 }}>{body}</span>
            </div>
          ))}
        </div>
      ) : error ? (
        <Empty icon="shield" title={t("Scan could not finish")}>{error}</Empty>
      ) : !data ? (
        <div style={{ display: "grid", gap: 14 }}>
          <div className="a-row"><Avatar src={null} size={36} /><b>{t("Reading the contract, pools and holders…")}</b></div>
          <div className="a-scanning" />
          <div className="a-scangrid"><Sk h={360} r={20} /><Sk h={520} r={20} /></div>
        </div>
      ) : (
        <Report r={data} />
      )}
    </div>
  );
}
