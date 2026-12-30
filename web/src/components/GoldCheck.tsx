"use client";
import { useId } from "react";

/** Gold scalloped tick for CAISSON's own coin. Only drawn where the address equals OFFICIAL_COIN. */
export function GoldCheck({ size = 18, label }: { size?: number; label?: string }) {
  const id = useId();
  const lobes = Array.from({ length: 10 }, (_, i) => {
    const r = (i / 10) * Math.PI * 2 - Math.PI / 2;
    return [(12 + Math.cos(r) * 8.1).toFixed(2), (12 + Math.sin(r) * 8.1).toFixed(2)] as const;
  });
  return (
    <svg className="gold-check" width={size} height={size} viewBox="0 0 24 24" role={label ? "img" : undefined} aria-label={label} aria-hidden={label ? undefined : true}>
      <defs>
        <linearGradient id={id} gradientUnits="userSpaceOnUse" x1="4" y1="2" x2="19" y2="23">
          <stop offset="0" stopColor="#FFE07A" />
          <stop offset=".45" stopColor="#EDB021" />
          <stop offset="1" stopColor="#B8730A" />
        </linearGradient>
      </defs>
      <g fill={`url(#${id})`}>
        <circle cx="12" cy="12" r="8.8" />
        {lobes.map(([x, y]) => <circle key={`${x}${y}`} cx={x} cy={y} r="3.05" />)}
      </g>
      <path d="M7.7 12.4l3 3 5.7-6.3" fill="none" stroke="#fff" strokeWidth="2.3" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
