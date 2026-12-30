"use client";
import Link from "next/link";
import { quoteLogo } from "@/lib/app/quotes";
import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { XL } from "@/lib/app/chain";
import { short } from "@/lib/app/format";
import { useT } from "@/lib/app/i18n";
import { Ic } from "./icons";
import type { TxStep } from "./wallet";

// ------------------------------------------------------------------ button

type BtnProps = {
  kind?: "primary" | "dark" | "soft" | "line" | "lime" | "buy" | "sell" | "ghost";
  size?: "s" | "m" | "l";
  block?: boolean;
  href?: string;
  icon?: string;
  /** Arrow on the right that nudges on hover. */
  arrow?: boolean;
  /** Transaction state: swaps the label for "Confirm in wallet" / "Pending" / a tick. */
  step?: TxStep;
  busy?: boolean;
  disabled?: boolean;
  type?: "button" | "submit";
  onClick?: () => void;
  children: ReactNode;
  title?: string;
};

export function Btn({ kind = "soft", size = "m", block, href, icon, arrow, step = "idle", busy, disabled, type = "button", onClick, children, title }: BtnProps) {
  const t = useT();
  const working = busy || step === "wallet" || step === "pending";
  const label =
    step === "wallet" ? t("Confirm in wallet") : step === "pending" ? t("Pending…") : step === "ok" ? t("Done") : step === "fail" ? t("Failed") : null;
  // keyed so a changed label blurs in (see .a-swap)
  const inner = (
    <span className="a-swap" key={label ?? "idle"}>
      {working ? <i className="a-spin" /> : step === "ok" ? <Ic n="check" className="a-done" /> : icon ? <Ic n={icon} /> : null}
      {label ?? children}
      {arrow && !label ? <Ic n="arrow" nudge /> : null}
    </span>
  );
  const common = { className: "a-btn", "data-kind": kind, "data-size": size, "data-block": block || undefined, "data-busy": working || undefined, title };
  if (href && !disabled) {
    return href.startsWith("/") ? (
      <Link href={href} {...common} onClick={onClick}>{inner}</Link>
    ) : (
      <a href={href} target="_blank" rel="noreferrer" {...common}>{inner}</a>
    );
  }
  return (
    <button type={type} {...common} disabled={disabled || working} onClick={onClick}>
      {inner}
    </button>
  );
}

// ------------------------------------------------------------------ tabs with a sliding indicator

export type TabItem<V extends string> = { value: V; label: ReactNode; count?: number | string };

export function Tabs<V extends string>({ items, value, onChange, kind, label }: { items: TabItem<V>[]; value: V; onChange: (v: V) => void; kind?: "line" | "dark"; label?: string }) {
  const wrap = useRef<HTMLDivElement>(null);
  const [ind, setInd] = useState<{ x: number; w: number } | null>(null);
  const measure = useCallback(() => {
    const el = wrap.current?.querySelector<HTMLElement>('[aria-selected="true"]');
    if (el) setInd({ x: el.offsetLeft, w: el.offsetWidth });
  }, []);
  useLayoutEffect(measure, [measure, value, items.length]);
  useEffect(() => {
    const ro = new ResizeObserver(measure);
    if (wrap.current) ro.observe(wrap.current);
    void document.fonts?.ready.then(measure);
    return () => ro.disconnect();
  }, [measure]);
  return (
    <div className="a-tabs" data-kind={kind} role="tablist" aria-label={label} ref={wrap}>
      {ind ? <span className="a-tab-ind" style={{ width: ind.w, transform: `translateX(${ind.x}px)` }} /> : null}
      {items.map((it) => (
        <button key={it.value} type="button" role="tab" className="a-tab" aria-selected={it.value === value} onClick={() => onChange(it.value)}>
          {it.label}
          {it.count !== undefined ? <span className="a-count">{it.count}</span> : null}
        </button>
      ))}
    </div>
  );
}

export function Switch({ on, onChange, label }: { on: boolean; onChange: (v: boolean) => void; label: string }) {
  return <button type="button" role="switch" aria-checked={on} aria-label={label} className="a-switch" onClick={() => onChange(!on)} />;
}

// ------------------------------------------------------------------ dropdown menu + select (never a native <select>)

export function Menu({ trigger, children, align, open, setOpen }: { trigger: ReactNode; children: ReactNode; align?: "right"; open: boolean; setOpen: (v: boolean) => void }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("pointerdown", away);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("pointerdown", away);
      document.removeEventListener("keydown", esc);
    };
  }, [open, setOpen]);
  return (
    <div className="a-menu-wrap" ref={ref}>
      {trigger}
      {open ? <div className="a-menu" data-align={align} role="menu">{children}</div> : null}
    </div>
  );
}

export function Select<V extends string>({ value, onChange, options, prefix, align }: { value: V; onChange: (v: V) => void; options: { value: V; label: string }[]; prefix?: string; align?: "right" }) {
  const [open, setOpen] = useState(false);
  const cur = options.find((o) => o.value === value);
  return (
    <Menu
      open={open}
      setOpen={setOpen}
      align={align}
      trigger={
        <button type="button" className="a-select" aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(!open)}>
          {prefix ? <span>{prefix}</span> : null}
          {cur?.label}
          <Ic n="chev" />
        </button>
      }
    >
      {options.map((o) => (
        <button key={o.value} type="button" role="menuitemradio" aria-checked={o.value === value} aria-selected={o.value === value} className="a-menu-item" onClick={() => { onChange(o.value); setOpen(false); }}>
          {o.label}
          {o.value === value ? <span style={{ marginLeft: "auto", display: "flex" }}><Ic n="check" /></span> : null}
        </button>
      ))}
    </Menu>
  );
}

// ------------------------------------------------------------------ modal (sheet on phones), with an exit transition

export function Modal({ open, onClose, title, children, width, className }: { open: boolean; onClose: () => void; title?: ReactNode; children: ReactNode; width?: number; className?: string }) {
  const [shown, setShown] = useState(open);
  const [closing, setClosing] = useState(false);
  useEffect(() => {
    if (open) {
      setShown(true);
      setClosing(false);
      return;
    }
    if (!shown) return;
    setClosing(true);
    const id = setTimeout(() => { setShown(false); setClosing(false); }, 240);
    return () => clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);
  useEffect(() => {
    if (!shown) return;
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    document.addEventListener("keydown", esc);
    const prev = document.documentElement.style.overflow;
    document.documentElement.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", esc);
      document.documentElement.style.overflow = prev;
    };
  }, [shown, onClose]);
  if (!shown) return null;
  return (
    <div className={className ? `a-modal ${className}` : "a-modal"} data-closing={closing || undefined} role="dialog" aria-modal="true" style={width ? ({ "--w": `${width}px` } as CSSProperties) : undefined}>
      <div className="a-modal-back" onClick={onClose} />
      <div className="a-modal-box">
        {title ? (
          <div className="a-modal-head">
            <h2 className="a-h2">{title}</h2>
            <button type="button" className="a-modal-x" aria-label="Close" onClick={onClose}><Ic n="x" /></button>
          </div>
        ) : null}
        {title ? <div className="a-modal-body">{children}</div> : children}
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ numbers that move

/** Counts up once when first shown, then follows the value. */
export function CountUp({ value, format }: { value: number; format: (n: number) => string }) {
  const [shown, setShown] = useState(0);
  const from = useRef(0);
  const first = useRef(true);
  useEffect(() => {
    const start = from.current;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reduce || (!first.current && Math.abs(value - start) < Math.abs(start) * 0.002)) {
      from.current = value;
      setShown(value);
      return;
    }
    const dur = first.current ? 900 : 500;
    first.current = false;
    const t0 = performance.now();
    let raf = 0;
    const tick = (now: number) => {
      const p = Math.min(1, (now - t0) / dur);
      const e = 1 - Math.pow(1 - p, 4);
      const v = start + (value - start) * e;
      from.current = v;
      setShown(v);
      if (p < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [value]);
  return <>{format(shown)}</>;
}

/** Flashes green or red for a moment when the number under it changes. */
export function Flash({ value, children, className }: { value: number; children: ReactNode; className?: string }) {
  const prev = useRef(value);
  const [dir, setDir] = useState<"up" | "down" | null>(null);
  useEffect(() => {
    if (value === prev.current) return;
    setDir(value > prev.current ? "up" : "down");
    prev.current = value;
    const id = setTimeout(() => setDir(null), 60);
    return () => clearTimeout(id);
  }, [value]);
  return <span className={className ? `a-flash ${className}` : "a-flash"} data-dir={dir ?? undefined}>{children}</span>;
}

export function Change({ value, digits = 1 }: { value: number; digits?: number }) {
  const up = value >= 0;
  const a = Math.abs(value);
  return (
    <span className={`a-chg ${up ? "a-up" : "a-down"}`}>
      <Ic n={up ? "up" : "down"} />
      {a >= 1000 ? Math.round(a).toLocaleString("en-US") : a.toFixed(digits)}%
    </span>
  );
}

// ------------------------------------------------------------------ sparkline

/** `calm`: the smallest move (as a part of the price) that may fill the height, so a stablecoin stays a flat line. */
export function Spark({ data, up, draw, fill, height, color, calm = 0 }: { data: number[]; up?: boolean; draw?: boolean; fill?: boolean; height?: number | string; color?: string; calm?: number }) {
  const id = useId();
  if (!data || data.length < 2) return <svg className="a-spark" style={height ? ({ "--h": typeof height === "number" ? `${height}px` : height } as CSSProperties) : undefined} />;
  const lo = Math.min(...data), hi = Math.max(...data);
  const pad = Math.max(0, hi * calm - (hi - lo)) / 2;
  const min = lo - pad, max = hi + pad;
  const span = max - min || max || 1;
  const pts = data.map((v, i) => [(i / (data.length - 1)) * 100, 30 - ((v - min) / span) * 26 - 2] as const);
  const line = pts.map(([x, y], i) => `${i ? "L" : "M"}${x.toFixed(2)} ${y.toFixed(2)}`).join("");
  const rising = up ?? data[data.length - 1]! >= data[0]!;
  const stroke = color ?? (rising ? "var(--a-up)" : "var(--a-down)");
  return (
    <svg className="a-spark" viewBox="0 0 100 30" preserveAspectRatio="none" data-draw={draw || undefined} style={height ? ({ "--h": typeof height === "number" ? `${height}px` : height } as CSSProperties) : undefined} aria-hidden="true">
      {fill ? (
        <>
          <defs>
            <linearGradient id={id} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" stopColor={stroke} stopOpacity="1" />
              <stop offset="1" stopColor={stroke} stopOpacity="0" />
            </linearGradient>
          </defs>
          <path className="a-spark-fill" d={`${line}L100 30L0 30Z`} fill={`url(#${id})`} style={{ opacity: 0.22 }} />
        </>
      ) : null}
      <path className="a-spark-line" d={line} stroke={stroke} />
    </svg>
  );
}

// ------------------------------------------------------------------ identity

/** A coin's picture, or a neutral coin glyph when it has none (never a letter). */
export function Avatar({ src, size, alt = "" }: { src: string | null | undefined; size?: number; alt?: string }) {
  const [bad, setBad] = useState(false);
  return (
    <span className="a-avatar" style={size ? ({ "--s": `${size}px` } as CSSProperties) : undefined}>
      {src && !bad ? <img src={src} alt={alt} loading="lazy" decoding="async" onError={() => setBad(true)} /> : <Ic n="coins" />}
    </span>
  );
}

export function QuoteLogo({ symbol }: { symbol: string }) {
  // a few stock tokens have no logo of their own yet: show their issuer's instead
  const [missing, setMissing] = useState("");
  return <img className="a-qlogo" src={missing === symbol ? "/assets/logos/xstocks.png" : quoteLogo(symbol)} alt={symbol} onError={() => setMissing(symbol)} />;
}

/** A small deterministic colour disc for a wallet address (not a logo, just a way to tell addresses apart). */
export function Jazz({ address, size }: { address: string; size?: number }) {
  const h = parseInt(address.slice(2, 8) || "0", 16);
  const a = h % 360, b = (a + 40 + ((h >> 8) % 120)) % 360;
  return <i className="a-jazz" style={{ background: `conic-gradient(from ${h % 180}deg, hsl(${a} 70% 58%), hsl(${b} 78% 62%), hsl(${a} 70% 58%))`, ...(size ? { width: size, height: size } : {}) }} />;
}

export function Copy({ text, children, label }: { text: string; children?: ReactNode; label?: string }) {
  const [done, setDone] = useState(false);
  return (
    <button
      type="button"
      className="a-copy a-mono"
      aria-label={label ?? "Copy"}
      onClick={(e) => {
        e.preventDefault();
        e.stopPropagation();
        void navigator.clipboard?.writeText(text).then(() => {
          setDone(true);
          setTimeout(() => setDone(false), 1200);
        });
      }}
    >
      {children}
      <span className="a-swap" key={done ? "y" : "n"}><Ic n={done ? "check" : "copy"} /></span>
    </button>
  );
}

export function Addr({ a, tx, head, tail }: { a: string; tx?: boolean; head?: number; tail?: number }) {
  return (
    <a className="a-link a-mono" href={`${XL.explorer}/${tx ? "tx" : "address"}/${a}`} target="_blank" rel="noreferrer">
      {short(a, head, tail)}
    </a>
  );
}

/** A small "i" with a tooltip. The bubble leans away from the nearest screen edge so it is never cut off. */
export function Tip({ text }: { text: string }) {
  const [align, setAlign] = useState<"left" | "right" | undefined>();
  const place = (el: HTMLElement) => {
    const r = el.getBoundingClientRect();
    setAlign(r.left < 130 ? "left" : r.right > document.documentElement.clientWidth - 130 ? "right" : undefined);
  };
  return (
    <span className="a-tip" data-tip={text} data-align={align} tabIndex={0} onPointerEnter={(e) => place(e.currentTarget)} onFocus={(e) => place(e.currentTarget)}>
      <Ic n="info" />
    </span>
  );
}

export function Progress({ value, tone }: { value: number; tone?: "lime" | "orange" }) {
  return <div className="a-progress" data-tone={tone} style={{ "--p": Math.max(0, Math.min(1, value)) } as CSSProperties}><i /></div>;
}

export function Sk({ w, h, r }: { w?: number | string; h?: number | string; r?: number }) {
  return <span className="a-sk" style={{ display: "block", width: w ?? "100%", height: h ?? 16, borderRadius: r }} />;
}

export function Empty({ icon = "compass", title, children }: { icon?: string; title: string; children?: ReactNode }) {
  return (
    <div className="a-empty">
      <Ic n={icon} />
      <b>{title}</b>
      {children}
    </div>
  );
}
