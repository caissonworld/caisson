"use client";
import { SOCIAL } from "@/lib/social";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { useLang } from "@/components/Lang";
import { useLive } from "@/components/Live";
import { useApi, useNow } from "@/lib/app/api";
import type { Deployment } from "@/lib/app/chain";
import { quoteAmount, short, usd } from "@/lib/app/format";
import { useT } from "@/lib/app/i18n";
import type { Coin, MarketRow, TapeTrade } from "@/lib/app/types";
import { coinHref } from "./coin";
import { Ic } from "./icons";
import { logoOf } from "./MarketTicket";
import { Toaster } from "./toast";
import { OfficialLine } from "../OfficialLine";
import { GoldCheck } from "../GoldCheck";
import { isOfficial } from "@/lib/app/official";
import { OfficialBadge } from "./Official";
import { Avatar, Btn, Change, Copy, Jazz, Menu, Modal } from "./ui";
import { WalletProvider, useWallet } from "./wallet";

const NAV = [
  { href: "/app", label: "Board", icon: "board" },
  { href: "/app/explore", label: "Explore", icon: "compass" },
  { href: "/app/trade", label: "Trade", icon: "candles" },
  { href: "/app/scan", label: "Scan", icon: "shield" },
  { href: "/app/creators", label: "Creator Center", icon: "user" },
  { href: "/app/leaderboard", label: "Leaderboard", icon: "trophy" },
  { href: "/app/portfolio", label: "Portfolio", icon: "wallet" },
];
const MORE = [
  { href: "/app/affiliate", label: "Affiliate", icon: "gift" },
  { href: "/app/boost", label: "Boost", icon: "bolt" },
  { href: "/app/analytics", label: "Analytics", icon: "chart" },
  { href: "/app/terms", label: "Terms", icon: "doc" },
  { href: "/app/docs", label: "Docs", icon: "info" },
];
/** Affiliate shows only where its contract exists. */
const MORE_PLAIN = MORE.filter((m) => m.href !== "/app/affiliate");
const useMore = () => (useWallet().d.affiliate ? MORE : MORE_PLAIN);
const isHere = (path: string, href: string) => (href === "/app" ? path === "/app" : path === href || path.startsWith(`${href}/`));

/** A thin bar across the top while the next page is on its way. */
function RouteBar() {
  const path = usePathname();
  const [on, setOn] = useState<"" | "go" | "done">("");
  const from = useRef(path);
  useEffect(() => {
    const click = (e: MouseEvent) => {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey) return;
      const a = (e.target as Element).closest?.("a[href^='/']") as HTMLAnchorElement | null;
      if (!a || a.target === "_blank") return;
      const next = new URL(a.href).pathname;
      if (next !== window.location.pathname) setOn("go");
    };
    document.addEventListener("click", click);
    return () => document.removeEventListener("click", click);
  }, []);
  useEffect(() => {
    if (from.current === path) return;
    from.current = path;
    setOn("done");
    const id = setTimeout(() => setOn(""), 460);
    return () => clearTimeout(id);
  }, [path]);
  return <div className="a-bar" data-on={on || undefined} />;
}

/** Latest trades on every coin, running across the top. */
function Tape() {
  const t = useT();
  const { data } = useApi<TapeTrade[]>("/trades?limit=24", 8000);
  const list = (data ?? []).filter((x) => !x.firstBuy);
  if (data && !list.length) return null; // nothing traded yet: no empty strip
  if (!data) return <div className="a-tape" />;
  // a short list is repeated so the strip is always wider than the screen
  const rows: TapeTrade[] = [];
  while (rows.length < 12) rows.push(...list);
  const item = (x: TapeTrade, k: string) => (
    <Link key={k} href={coinHref(x.coin)} className="a-tape-item" tabIndex={k.startsWith("b") ? -1 : 0} aria-hidden={k.startsWith("b") || undefined}>
      <Avatar src={x.coinInfo.image} />
      <b>${x.coinInfo.symbol}</b>
      {isOfficial(x.coinInfo.address) ? <GoldCheck size={13} /> : null}
      <i data-buy={x.isBuy || undefined} data-sell={!x.isBuy || undefined}>{x.isBuy ? t("Buy") : t("Sell")}</i>
      <span className="a-mono">{quoteAmount(x.quoteAmount, x.coinInfo.quote)}</span>
      <span className="a-mono">{short(x.trader, 4, 4)}</span>
    </Link>
  );
  return (
    <div className="a-tape" aria-label={t("Latest trades")}>
      <div className="a-tape-track" style={{ "--dur": `${rows.length * 4.2}s` } as CSSProperties}>
        {rows.map((x, n) => item(x, `a${n}-${x.id}`))}
        {rows.map((x, n) => item(x, `b${n}-${x.id}`))}
      </div>
    </div>
  );
}

function WalletButton() {
  const t = useT();
  const w = useWallet();
  const [open, setOpen] = useState(false);
  if (!w.address) return <Btn kind="dark" icon="wallet" onClick={w.openModal}>{t("Connect")}</Btn>;
  return (
    <Menu
      open={open}
      setOpen={setOpen}
      align="right"
      trigger={
        <button type="button" className="a-wbtn" aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(!open)}>
          <Jazz address={w.address} size={28} />
          <span className="a-wname a-mono">{short(w.address, 5, 4)}</span>
        </button>
      }
    >
      <div style={{ padding: "8px 10px 6px", display: "grid", gap: 2 }}>
        <small className="a-mute">{w.walletName}</small>
        <Copy text={w.address}>{short(w.address, 8, 6)}</Copy>
      </div>
      <hr />
      <Link href="/app/portfolio" className="a-menu-item" onClick={() => setOpen(false)}><Ic n="wallet" />{t("Portfolio")}</Link>
      <Link href="/app/creators" className="a-menu-item" onClick={() => setOpen(false)}><Ic n="user" />{t("Creator Center")}</Link>
      {w.d.affiliate ? <Link href="/app/affiliate" className="a-menu-item" onClick={() => setOpen(false)}><Ic n="gift" />{t("Affiliate earnings")}</Link> : null}
      <button type="button" className="a-menu-item" onClick={() => { setOpen(false); w.openModal(); }}><Ic n="swap" />{t("Switch wallet")}</button>
      <hr />
      <button type="button" className="a-menu-item" onClick={() => { setOpen(false); w.disconnect(); }}><Ic n="x" />{t("Disconnect")}</button>
    </Menu>
  );
}

function WalletModal() {
  const t = useT();
  const w = useWallet();
  return (
    <Modal open={w.modal} onClose={w.closeModal} title={t("Connect a wallet")} width={420}>
      <div style={{ display: "grid", gap: 4 }}>
        {w.d.network === "fork" ? <p className="a-hint" style={{ padding: "0 4px 8px" }}>{t("This is the local test network. Only test wallets work here; no real funds are involved.")}</p> : null}
        {w.options.map((o) => (
          <button key={o.id} type="button" className="a-wopt" disabled={!!w.connecting} onClick={() => void w.connect(o)}>
            {o.icon ? <img src={o.icon} alt="" /> : <span className="a-wglyph"><Ic n="wallet" /></span>}
            <span className="a-grow">
              <b>{o.name}</b>
              {o.note ? <small>{o.note}</small> : null}
            </span>
            {w.connecting === o.id ? <i className="a-spin" /> : <Ic n="arrow" />}
          </button>
        ))}
        {w.options.length === 0 ? (
          <div className="a-empty" style={{ padding: "24px 8px" }}>
            <Ic n="wallet" />
            <b>{t("No wallet found")}</b>
            <span>{t("Install Rabby, OKX Wallet or MetaMask, then reload this page.")}</span>
          </div>
        ) : null}
        <p className="a-hint" style={{ padding: "10px 4px 0" }}>{t("CAISSON never holds your funds. Every action is a transaction you sign yourself.")}</p>
      </div>
    </Modal>
  );
}

/** Search coins by name, ticker or address; jump to any page. Opens with "/" or Ctrl/Cmd+K. No open animation: it is used constantly. */
function Command({ open, onClose }: { open: boolean; onClose: () => void }) {
  const t = useT();
  const router = useRouter();
  const menu = useMore();
  const [q, setQ] = useState("");
  const [debounced, setDebounced] = useState("");
  const [sel, setSel] = useState(0);
  useEffect(() => {
    const id = setTimeout(() => setDebounced(q.trim()), 160);
    return () => clearTimeout(id);
  }, [q]);
  useEffect(() => { if (open) { setQ(""); setSel(0); } }, [open]);
  const { data: found } = useApi<Coin[]>(open ? `/coins?limit=8&sort=${debounced ? "mcap" : "trending"}${debounced ? `&q=${encodeURIComponent(debounced)}` : ""}` : null);
  const { data: market } = useApi<MarketRow[]>(open && debounced.length >= 2 ? `/market/search?q=${encodeURIComponent(debounced.slice(0, 60))}` : null);
  const isAddr = /^0x[0-9a-fA-F]{40}$/.test(debounced);
  const rows = useMemo(() => {
    const out: { key: string; node: ReactNode; go: string }[] = [];
    for (const c of found ?? []) {
      out.push({
        key: c.address,
        go: coinHref(c.address),
        node: (
          <>
            <Avatar src={c.image} size={36} />
            <span className="a-grow"><b>{c.name}</b> <span className="a-mono a-mute">${c.symbol}</span> <OfficialBadge c={c} /></span>
            <span className="a-mono">{usd(c.mcapUsd)}</span>
            <Change value={c.change24h} />
          </>
        ),
      });
    }
    // tokens from the rest of X Layer; coins launched here are already above
    const ours = new Set((found ?? []).map((c) => c.address.toLowerCase()));
    for (const r of (debounced.length >= 2 ? market ?? [] : []).filter((x) => !ours.has(x.address)).slice(0, 6)) {
      out.push({
        key: `m${r.address}`,
        go: `/app/trade/${r.address}`,
        node: (
          <>
            <Avatar src={logoOf(r)} size={36} />
            <span className="a-grow a-trunc"><b>{r.name}</b> <span className="a-mono a-mute">{r.symbol} · {short(r.address)}</span> <OfficialBadge c={r} /></span>
            <span className="a-mono">{usd(r.mcapUsd ?? r.fdvUsd)}</span>
            {r.change24h === null ? null : <Change value={r.change24h} />}
          </>
        ),
      });
    }
    if (isAddr) out.push({ key: "scan", go: `/app/scan?a=${debounced}`, node: <><span className="a-wglyph" style={{ width: 36, height: 36, borderRadius: 10, display: "grid", placeItems: "center", background: "var(--a-soft2)" }}><Ic n="shield" /></span><span className="a-grow"><b>{t("Scan this token")}</b> <span className="a-mono a-mute">{short(debounced)}</span></span></> });
    const ql = debounced.toLowerCase();
    for (const p of [...NAV, ...menu, { href: "/app/launch", label: "Launch", icon: "rocket" }]) {
      if (!ql || t(p.label).toLowerCase().includes(ql) || p.label.toLowerCase().includes(ql)) {
        out.push({ key: p.href, go: p.href, node: <><span style={{ width: 36, height: 36, borderRadius: 10, display: "grid", placeItems: "center", background: "var(--a-soft)" }}><Ic n={p.icon} /></span><b className="a-grow">{t(p.label)}</b><Ic n="arrow" /></> });
      }
    }
    return out;
  }, [found, market, isAddr, debounced, t, menu]);
  const go = (href: string) => { onClose(); router.push(href); };
  return (
    <Modal open={open} onClose={onClose} className="a-cmd" width={620}>
      <div className="a-cmd-in">
        <Ic n="search" />
        <input
          autoFocus
          value={q}
          placeholder={t("Search coins, tickers, addresses")}
          aria-label={t("Search")}
          onChange={(e) => { setQ(e.target.value); setSel(0); }}
          onKeyDown={(e) => {
            if (e.key === "ArrowDown") { e.preventDefault(); setSel((s) => Math.min(rows.length - 1, s + 1)); }
            if (e.key === "ArrowUp") { e.preventDefault(); setSel((s) => Math.max(0, s - 1)); }
            if (e.key === "Enter" && rows[sel]) go(rows[sel].go);
          }}
        />
        <kbd className="a-mono a-mute" style={{ fontSize: 11 }}>esc</kbd>
      </div>
      <div className="a-cmd-list" role="listbox">
        {rows.map((r, i) => (
          <button key={r.key} type="button" role="option" aria-selected={i === sel} className="a-cmd-row" onMouseMove={() => setSel(i)} onClick={() => go(r.go)}>
            {r.node}
          </button>
        ))}
        {rows.length === 0 ? <div className="a-empty" style={{ padding: 28 }}><b>{t("Nothing found")}</b></div> : null}
      </div>
    </Modal>
  );
}

function Top({ openSearch }: { openSearch: () => void }) {
  const t = useT();
  const path = usePathname();
  const { lang, setLang } = useLang();
  const { block, okb, beat } = useLive();
  const menu = useMore();
  const [more, setMore] = useState(false);
  return (
    <header className="a-top">
      <Link href="/" className="a-logo" aria-label={t("CAISSON home")}>
        <img src="/assets/logos/caisson-mark.svg" width={47} height={30} alt="" />
        <b>CAISSON</b>
      </Link>
      <nav className="a-nav" aria-label={t("Main")}>
        {NAV.map((n) => (
          <Link key={n.href} href={n.href} className="a-nav-link" aria-current={isHere(path, n.href) ? "page" : undefined}>{t(n.label)}</Link>
        ))}
        <Menu
          open={more}
          setOpen={setMore}
          trigger={
            <button type="button" className="a-nav-link" aria-haspopup="menu" aria-expanded={more} aria-current={menu.some((m) => isHere(path, m.href)) ? "page" : undefined} onClick={() => setMore(!more)}>
              {t("More")}<Ic n="chev" />
            </button>
          }
        >
          {menu.map((m) => (
            <Link key={m.href} href={m.href} className="a-menu-item" aria-current={isHere(path, m.href) ? "true" : undefined} onClick={() => setMore(false)}><Ic n={m.icon} />{t(m.label)}</Link>
          ))}
          <hr />
          <Link href="/" className="a-menu-item" onClick={() => setMore(false)}><Ic n="globe" />{t("About CAISSON")}</Link>
        </Menu>
      </nav>
      <div className="a-top-right">
        <button type="button" className="a-searchbtn" onClick={openSearch} aria-label={t("Search")}>
          <Ic n="search" /><span>{t("Search coins")}</span><kbd>/</kbd>
        </button>
        <span className="a-live a-mono" title={t("Latest X Layer block")}>
          <img src="/assets/logos/xlayer.png" alt="X Layer" />
          <i key={beat} className={beat > 1 ? "beat" : undefined} />
          {block ? block.toLocaleString("en-US") : "…"}
        </span>
        <span className="a-live a-mono" data-okb title={t("OKB price")}>
          <img src="/assets/logos/okb.png" alt="OKB" style={{ borderRadius: "50%" }} />
          {okb ? `$${okb.toFixed(2)}` : "…"}
        </span>
        <button type="button" className="a-langbtn" onClick={() => setLang(lang === "en" ? "zh" : "en")} aria-label={lang === "en" ? "切换到中文" : "Switch to English"}>
          {lang === "en" ? "中文" : "EN"}
        </button>
        <span className="a-launchbtn"><Btn kind="primary" href="/app/launch" icon="rocket">{t("Launch")}</Btn></span>
        <WalletButton />
      </div>
    </header>
  );
}

function TabBar({ openMore }: { openMore: () => void }) {
  const t = useT();
  const path = usePathname();
  const tab = (href: string, icon: string, label: string) => (
    <Link href={href} aria-current={isHere(path, href) ? "page" : undefined}><Ic n={icon} />{t(label)}</Link>
  );
  return (
    <nav className="a-tabbar" aria-label={t("Main")}>
      {tab("/app", "board", "Board")}
      {tab("/app/trade", "candles", "Trade")}
      <Link href="/app/launch" className="a-fab" aria-label={t("Launch a coin")}><Ic n="plus" /></Link>
      {tab("/app/scan", "shield", "Scan")}
      <button type="button" onClick={openMore}><Ic n="menu" />{t("More")}</button>
    </nav>
  );
}

function Foot({ d }: { d: Deployment }) {
  const t = useT();
  return (
    <footer className="a-foot">
      <OfficialLine />
      <span>© 2026 CAISSON</span>
      <span className="a-row" style={{ gap: 6 }}><img src="/assets/logos/xlayer.png" alt="" width={14} height={14} style={{ borderRadius: 3 }} />{t("Built on X Layer")}</span>
      <span className="a-row" style={{ gap: 6 }}><img src="/assets/logos/uniswap.svg" alt="" width={14} height={14} />{t("Trades settle on Uniswap v4")}</span>
      <nav>
        <Link href="/app/terms">{t("Terms")}</Link>
        <Link href="/app/docs">{t("Docs")}</Link>
        <Link href="/app/analytics">{t("Analytics")}</Link>
        <Copy text={d.launcher} label={t("Copy launcher address")}>{t("Launcher")} {short(d.launcher)}</Copy>
        <span className="a-foot-social">
          <a href={SOCIAL.x} target="_blank" rel="noreferrer" aria-label="CAISSON on X"><svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z" /></svg></a>
          <a href={SOCIAL.github} target="_blank" rel="noreferrer" aria-label="CAISSON on GitHub"><svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M12 .5a11.5 11.5 0 0 0-3.64 22.41c.58.1.79-.25.79-.56v-2c-3.2.7-3.88-1.37-3.88-1.37-.53-1.33-1.28-1.69-1.28-1.69-1.05-.71.08-.7.08-.7 1.16.08 1.77 1.19 1.77 1.19 1.03 1.77 2.7 1.26 3.36.96.1-.75.4-1.26.73-1.55-2.55-.29-5.24-1.28-5.24-5.68 0-1.26.45-2.28 1.19-3.09-.12-.29-.52-1.46.11-3.05 0 0 .97-.31 3.17 1.18a11 11 0 0 1 5.77 0c2.2-1.49 3.17-1.18 3.17-1.18.63 1.59.23 2.76.11 3.05.74.81 1.19 1.83 1.19 3.09 0 4.41-2.69 5.39-5.26 5.67.41.36.78 1.06.78 2.14v3.17c0 .31.21.67.8.56A11.5 11.5 0 0 0 12 .5z" /></svg></a>
        </span>
      </nav>
    </footer>
  );
}

export function Shell({ d, children }: { d: Deployment; children: ReactNode }) {
  return (
    <WalletProvider d={d}>
      <ShellInner d={d}>{children}</ShellInner>
    </WalletProvider>
  );
}

function ShellInner({ d, children }: { d: Deployment; children: ReactNode }) {
  const t = useT();
  const path = usePathname();
  const [search, setSearch] = useState(false);
  const [more, setMore] = useState(false);
  useNow(30); // keeps the chain clock in sync app-wide
  const menu = useMore();
  const health = useApi<{ ok: boolean }>("/info", 20000);

  useEffect(() => {
    // the landing opens every load at its hero; inside the app, back/forward should restore the scroll position
    if ("scrollRestoration" in history) history.scrollRestoration = "auto";
    const key = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement;
      const typing = el?.tagName === "INPUT" || el?.tagName === "TEXTAREA" || el?.isContentEditable;
      if ((e.key === "k" && (e.metaKey || e.ctrlKey)) || (e.key === "/" && !typing)) {
        e.preventDefault();
        setSearch(true);
      }
    };
    document.addEventListener("keydown", key);
    return () => document.removeEventListener("keydown", key);
  }, []);
  useEffect(() => { setMore(false); }, [path]);

  return (
    <div className="ap">
      <RouteBar />
      {d.network === "fork" ? <div className="a-forknote"><Ic n="info" />{t("Local test network: example coins, test wallets, no real funds.")}</div> : null}
      {health.error && !health.data ? <div className="a-forknote" style={{ background: "var(--a-warn-bg)", color: "var(--a-warn)" }}><Ic n="info" />{t("Live data is not reachable right now. Your wallet and your coins are not affected.")}</div> : null}
      <Tape />
      <Top openSearch={() => setSearch(true)} />
      <main className="a-main">{children}</main>
      <Foot d={d} />
      <TabBar openMore={() => setMore(true)} />
      <Modal open={more} onClose={() => setMore(false)} title={t("Menu")}>
        <div style={{ display: "grid", gap: 2 }}>
          {[...NAV.slice(2), ...menu].map((m) => (
            <Link key={m.href} href={m.href} className="a-menu-item" style={{ height: 48 }} aria-current={isHere(path, m.href) ? "true" : undefined}><Ic n={m.icon} />{t(m.label)}</Link>
          ))}
        </div>
      </Modal>
      <Command open={search} onClose={() => setSearch(false)} />
      <WalletModal />
      <Toaster />
    </div>
  );
}
