"use client";
// The main colour of a coin's picture, so a boosted coin's poster wears its own colour instead of a stock one.
import { useEffect, useState, type CSSProperties } from "react";

type Tint = { h: number; s: number };
const cache = new Map<string, Promise<Tint | null>>();

/** Reads the picture at 32x32 and picks the strongest hue. Pictures come from our own /api/x/img, so the canvas stays readable. */
function read(src: string): Promise<Tint | null> {
  let p = cache.get(src);
  if (p) return p;
  p = new Promise((done) => {
    const img = new Image();
    img.decoding = "async";
    img.onerror = () => done(null);
    img.onload = () => {
      try {
        const n = 32;
        const cv = document.createElement("canvas");
        cv.width = cv.height = n;
        const g = cv.getContext("2d", { willReadFrequently: true })!;
        g.drawImage(img, 0, 0, n, n);
        const px = g.getImageData(0, 0, n, n).data;
        const bins = Array.from({ length: 24 }, () => ({ w: 0, x: 0, y: 0, s: 0 }));
        let total = 0;
        for (let i = 0; i < px.length; i += 4) {
          const r = px[i]! / 255, gr = px[i + 1]! / 255, b = px[i + 2]! / 255;
          const max = Math.max(r, gr, b), min = Math.min(r, gr, b), d = max - min, l = (max + min) / 2;
          if (d < 0.04 || px[i + 3]! < 128) continue;
          const h = (max === r ? ((gr - b) / d + 6) % 6 : max === gr ? (b - r) / d + 2 : (r - gr) / d + 4) * 60;
          const s = d / (1 - Math.abs(2 * l - 1) || 1);
          const w = d * d; // vivid pixels count most
          const bin = bins[Math.floor(h / 15) % 24]!;
          bin.w += w;
          bin.x += Math.cos((h * Math.PI) / 180) * w;
          bin.y += Math.sin((h * Math.PI) / 180) * w;
          bin.s += Math.min(1, s) * w;
          total += w;
        }
        const best = bins.reduce((a, b) => (b.w > a.w ? b : a));
        done(total < 1 ? null : { h: Math.round(((Math.atan2(best.y, best.x) * 180) / Math.PI + 360) % 360), s: best.s / best.w });
      } catch {
        done(null);
      }
    };
    img.src = src;
  });
  cache.set(src, p);
  return p;
}

/** CSS variables: --c a light accent (dark text is readable on it), --deep a near-black of the same hue (white text is readable on it). */
export function useTint(src: string | null | undefined, on = true): CSSProperties {
  const [t, setT] = useState<Tint | null>(null);
  useEffect(() => {
    let live = true;
    if (src && on) void read(src).then((x) => { if (live) setT(x); });
    else setT(null);
    return () => { live = false; };
  }, [src, on]);
  const h = t?.h ?? 24;
  const s = t ? Math.max(0.64, Math.min(0.92, t.s)) : 0.86;
  return { "--c": `hsl(${h} ${Math.round(s * 100)}% 72%)`, "--deep": `hsl(${h} ${Math.round(Math.min(0.42, s * 0.5) * 100)}% 11%)` } as CSSProperties;
}
