"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { price as fmtPrice, usd } from "@/lib/app/format";
import type { Candle } from "@/lib/app/types";

export type Bar = { t: number; o: number; h: number; l: number; c: number; v: number; n: number };

/** priceE18 strings (raw quote units per whole token x 1e18) -> USD price or USD market cap. `k` = USD per RAW quote unit. */
export function toBars(candles: Candle[], k: number, mcap: boolean, volK: number): Bar[] {
  const f = (s: string) => (Number(s) / 1e18) * k * (mcap ? 1e9 : 1);
  return candles.map((x) => ({ t: x.t, o: f(x.open), h: f(x.high), l: f(x.low), c: f(x.close), v: Number(x.volume) * volK, n: x.trades }));
}

const UP = "#0B9A5E", DOWN = "#E5484D", GRID = "#EFEAE4", TEXT = "#8A8079", INK = "#17120F", ORANGE = "#EE7328";
const timeLabel = (t: number, tf: number) => {
  const d = new Date(t * 1000);
  const p = (n: number) => String(n).padStart(2, "0");
  return tf >= 86400 ? `${p(d.getDate())}/${p(d.getMonth() + 1)}` : `${p(d.getHours())}:${p(d.getMinutes())}`;
};

/**
 * Candle chart on a canvas: candles, volume, last-price line, crosshair. Drag to pan, buttons to zoom.
 * Only the first paint animates (candles rise from the baseline); live updates just redraw.
 */
export function Chart({ bars, tf, mcap, log, onHover }: { bars: Bar[]; tf: number; mcap: boolean; log: boolean; onHover?: (b: Bar | null) => void }) {
  const box = useRef<HTMLDivElement>(null);
  const cv = useRef<HTMLCanvasElement>(null);
  const dot = useRef<HTMLDivElement>(null);
  const [step, setStep] = useState(() => (typeof window !== "undefined" && window.innerWidth < 560 ? 6 : 9)); // px per candle (body + gap)
  const view = useRef({ offset: 0, cross: null as { x: number; y: number } | null, grow: 1, w: 0, h: 0 });
  const drag = useRef<{ x: number; offset: number } | null>(null);
  const grown = useRef(false);
  const raf = useRef(0);
  const fmt = useMemo(() => (mcap ? (n: number) => usd(n) : (n: number) => fmtPrice(n)), [mcap]);

  const draw = () => {
    const c = cv.current, wrap = box.current;
    if (!c || !wrap) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const W = wrap.clientWidth, H = wrap.clientHeight;
    if (c.width !== Math.round(W * dpr) || c.height !== Math.round(H * dpr)) {
      c.width = Math.round(W * dpr);
      c.height = Math.round(H * dpr);
    }
    const g = c.getContext("2d");
    if (!g) return;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, W, H);
    const v = view.current;
    v.w = W; v.h = H;
    const padR = 66, padB = 24, padT = 12;
    const plotW = W - padR, plotH = H - padB - padT;
    const volH = Math.round(plotH * 0.17);
    const priceH = plotH - volH - 8;
    const count = Math.max(8, Math.floor(plotW / step));
    const maxOffset = Math.max(0, bars.length - Math.floor(count * 0.4));
    v.offset = Math.max(0, Math.min(maxOffset, v.offset));
    const end = bars.length - Math.round(v.offset); // exclusive
    const start = Math.max(0, end - count);
    const vis = bars.slice(start, end);
    g.font = '11px "JetBrains Mono", ui-monospace, monospace';
    g.textBaseline = "middle";
    if (vis.length === 0) return;

    let lo = Infinity, hi = -Infinity, vmax = 0;
    for (const b of vis) { lo = Math.min(lo, b.l); hi = Math.max(hi, b.h); vmax = Math.max(vmax, b.v); }
    if (hi === lo) { hi *= 1.02; lo *= 0.98; }
    const useLog = log && lo > 0;
    const pad = useLog ? 0 : (hi - lo) * 0.08;
    const a = useLog ? Math.log(lo) - (Math.log(hi) - Math.log(lo)) * 0.08 : lo - pad;
    const z = useLog ? Math.log(hi) + (Math.log(hi) - Math.log(lo)) * 0.08 : hi + pad;
    const y = (p: number) => padT + priceH - (((useLog ? Math.log(Math.max(p, 1e-300)) : p) - a) / (z - a)) * priceH;
    const unY = (py: number) => { const q = a + ((padT + priceH - py) / priceH) * (z - a); return useLog ? Math.exp(q) : q; };
    // right-aligned: the newest candle sits at the right edge of the plot
    const x = (i: number) => plotW - (vis.length - i) * step + step / 2;

    // grid + price labels
    g.strokeStyle = GRID; g.lineWidth = 1; g.fillStyle = TEXT; g.textAlign = "left";
    for (let k = 0; k <= 4; k++) {
      const py = Math.round(padT + (priceH * k) / 4) + 0.5;
      g.beginPath(); g.moveTo(0, py); g.lineTo(plotW, py); g.stroke();
      g.fillText(fmt(unY(py)), plotW + 8, py);
    }
    // time labels
    g.textAlign = "center";
    const every = Math.max(1, Math.round(92 / step));
    for (let i = vis.length - 1; i >= 0; i -= every) {
      const px = x(i);
      if (px < 24) break;
      g.fillText(timeLabel(vis[i]!.t, tf), px, H - padB / 2);
    }

    // candles + volume
    const body = Math.max(1, Math.min(step - 2, Math.round(step * 0.68)));
    const baseY = y(vis[0]!.o);
    const gr = v.grow;
    for (let i = 0; i < vis.length; i++) {
      const b = vis[i]!;
      const up = b.c >= b.o;
      const col = up ? UP : DOWN;
      const px = Math.round(x(i));
      const m = (py: number) => baseY + (py - baseY) * gr;
      const yo = m(y(b.o)), yc = m(y(b.c)), yh = m(y(b.h)), yl = m(y(b.l));
      g.strokeStyle = col; g.fillStyle = col;
      g.beginPath(); g.moveTo(px + 0.5, yh); g.lineTo(px + 0.5, yl); g.stroke();
      const top = Math.min(yo, yc), hgt = Math.max(1, Math.abs(yc - yo));
      g.fillRect(px - Math.floor(body / 2), top, body, hgt);
      if (vmax > 0 && b.v > 0) {
        g.globalAlpha = 0.22;
        const vh = Math.max(1, (b.v / vmax) * volH * gr);
        g.fillRect(px - Math.floor(body / 2), padT + plotH - vh, body, vh);
        g.globalAlpha = 1;
      }
    }

    // last price line + tag
    const last = bars[bars.length - 1]!;
    const ly = Math.round(y(last.c)) + 0.5;
    if (ly > padT - 2 && ly < padT + priceH + 2) {
      g.setLineDash([3, 3]); g.strokeStyle = ORANGE;
      g.beginPath(); g.moveTo(0, ly); g.lineTo(plotW, ly); g.stroke(); g.setLineDash([]);
      g.fillStyle = ORANGE;
      const tag = fmt(last.c);
      const tw = Math.max(50, g.measureText(tag).width + 12);
      g.beginPath(); g.roundRect(plotW + 3, ly - 9, tw, 18, 5); g.fill();
      g.fillStyle = "#1a0d05"; g.textAlign = "left"; g.fillText(tag, plotW + 9, ly);
    }
    // the pulsing dot is a DOM node (a CSS animation on the compositor, no frame loop here)
    if (dot.current) {
      const shown = end === bars.length && ly > padT && ly < padT + priceH;
      dot.current.style.opacity = shown ? "1" : "0";
      dot.current.style.transform = `translate(${Math.round(x(vis.length - 1))}px, ${ly}px)`;
    }

    // crosshair
    if (v.cross && v.cross.x < plotW && v.cross.y > padT && v.cross.y < padT + plotH) {
      const i = Math.max(0, Math.min(vis.length - 1, Math.round((v.cross.x - (plotW - vis.length * step + step / 2)) / step)));
      const px = Math.round(x(i)) + 0.5, py = Math.round(v.cross.y) + 0.5;
      g.strokeStyle = "#B9ADA3"; g.setLineDash([2, 3]);
      g.beginPath(); g.moveTo(px, padT); g.lineTo(px, padT + plotH); g.moveTo(0, py); g.lineTo(plotW, py); g.stroke(); g.setLineDash([]);
      if (py < padT + priceH) {
        g.fillStyle = INK;
        const tag = fmt(unY(py));
        const tw = Math.max(50, g.measureText(tag).width + 12);
        g.beginPath(); g.roundRect(plotW + 3, py - 9, tw, 18, 5); g.fill();
        g.fillStyle = "#fff"; g.textAlign = "left"; g.fillText(tag, plotW + 9, py);
      }
      const tl = timeLabel(vis[i]!.t, tf);
      const lw = g.measureText(tl).width + 12;
      g.fillStyle = INK; g.beginPath(); g.roundRect(px - lw / 2, H - padB + 3, lw, 18, 5); g.fill();
      g.fillStyle = "#fff"; g.textAlign = "center"; g.fillText(tl, px, H - padB + 12);
      onHover?.(vis[i]!);
    }
  };

  const schedule = () => {
    cancelAnimationFrame(raf.current);
    raf.current = requestAnimationFrame(draw);
  };

  // first data: candles rise once
  useEffect(() => {
    if (bars.length === 0) return;
    if (grown.current || window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      view.current.grow = 1;
      schedule();
      return;
    }
    grown.current = true;
    const t0 = performance.now();
    let id = 0;
    const tick = (now: number) => {
      const p = Math.min(1, (now - t0) / 620);
      view.current.grow = 1 - Math.pow(1 - p, 4);
      draw();
      if (p < 1) id = requestAnimationFrame(tick);
    };
    id = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bars.length === 0]);

  useEffect(schedule, [bars, step, tf, mcap, log]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { view.current.offset = 0; grown.current = false; }, [tf]);
  useEffect(() => {
    const ro = new ResizeObserver(schedule);
    if (box.current) ro.observe(box.current);
    void document.fonts?.ready.then(schedule);
    return () => { ro.disconnect(); cancelAnimationFrame(raf.current); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const local = (e: React.PointerEvent) => {
    const r = box.current!.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };
  return (
    <div
      className="a-chart"
      ref={box}
      onPointerDown={(e) => {
        if (e.pointerType === "mouse" && e.button !== 0) return;
        drag.current = { x: e.clientX, offset: view.current.offset };
        (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
      }}
      onPointerMove={(e) => {
        if (drag.current) view.current.offset = drag.current.offset + (e.clientX - drag.current.x) / step;
        view.current.cross = e.pointerType === "touch" && drag.current ? null : local(e);
        schedule();
      }}
      onPointerUp={() => { drag.current = null; }}
      onPointerCancel={() => { drag.current = null; }}
      onPointerLeave={() => { view.current.cross = null; onHover?.(null); schedule(); }}
      style={{ cursor: "crosshair" }}
    >
      <canvas ref={cv} />
      <div ref={dot} className="a-chart-dot" />
      <div className="a-chart-zoom">
        <button type="button" aria-label="Zoom out" onClick={() => setStep((s) => Math.max(3, Math.round(s * 0.72)))}>−</button>
        <button type="button" aria-label="Zoom in" onClick={() => setStep((s) => Math.min(28, Math.round(s * 1.4)))}>+</button>
      </div>
    </div>
  );
}
