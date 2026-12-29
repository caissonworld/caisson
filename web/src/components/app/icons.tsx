// Line icons for the app (16 px grid, stroke follows the text colour).
import type { ReactNode } from "react";

const P: Record<string, ReactNode> = {
  check: <path d="M3.5 8.5l3 3 6-7" />,
  x: <path d="M4 4l8 8M12 4l-8 8" />,
  info: <><circle cx="8" cy="8" r="6" /><path d="M8 7.2v3.6M8 5.1v.1" /></>,
  ext: <path d="M6 3.5h6.5V10M12.2 3.8L4 12" />,
  arrow: <path d="M3 8h10M9 4l4 4-4 4" />,
  up: <path d="M8 13V3M4 7l4-4 4 4" />,
  down: <path d="M8 3v10M4 9l4 4 4-4" />,
  chev: <path d="M4 6l4 4 4-4" />,
  search: <><circle cx="7" cy="7" r="4.4" /><path d="M10.4 10.4L14 14" /></>,
  copy: <><rect x="5.5" y="5.5" width="8" height="8" rx="1.8" /><path d="M3 10.5V4a1.5 1.5 0 0 1 1.5-1.5H10" /></>,
  bolt: <path d="M9 1.8L3.6 9h3.9l-.9 5.2L12.4 7H8.3L9 1.8z" fill="currentColor" stroke="none" />,
  lock: <><rect x="3.2" y="7.2" width="9.6" height="6.8" rx="1.7" /><path d="M5.4 7.2V5.3a2.6 2.6 0 0 1 5.2 0v1.9" /></>,
  shield: <path d="M8 1.8l5 1.9v4.1c0 3-2.1 5.2-5 6.4-2.9-1.2-5-3.4-5-6.4V3.7l5-1.9z" />,
  coins: <><ellipse cx="8" cy="4.6" rx="5" ry="2.3" /><path d="M3 4.6v3.4c0 1.3 2.2 2.3 5 2.3s5-1 5-2.3V4.6M3 8v3.4c0 1.3 2.2 2.3 5 2.3s5-1 5-2.3V8" /></>,
  wallet: <><rect x="2" y="4" width="12" height="9.5" rx="2" /><path d="M2 6.5h12M10.8 9.6h.9" /></>,
  grid: <><rect x="2.5" y="2.5" width="4.5" height="4.5" rx="1" /><rect x="9" y="2.5" width="4.5" height="4.5" rx="1" /><rect x="2.5" y="9" width="4.5" height="4.5" rx="1" /><rect x="9" y="9" width="4.5" height="4.5" rx="1" /></>,
  rows: <path d="M2.5 4h11M2.5 8h11M2.5 12h11" />,
  board: <path d="M3 13.5V9M8 13.5V2.5M13 13.5V6" />,
  compass: <><circle cx="8" cy="8" r="6" /><path d="M10.4 5.6L9 9l-3.4 1.4L7 7l3.4-1.4z" /></>,
  rocket: <><path d="M9.5 2c2.2.2 4.3 2.3 4.5 4.5L9 11.5 4.5 7 9.5 2z" /><path d="M4.5 7L2 7.6l1.8 1.8M9 11.5L8.4 14l-1.8-1.8M4.8 11.2l-1.6 1.6" /></>,
  candles: <><path d="M4.5 2v12M11.5 1.5v10" /><rect x="3" y="5" width="3" height="5" rx=".7" fill="currentColor" stroke="none" /><rect x="10" y="3.5" width="3" height="4.5" rx=".7" fill="currentColor" stroke="none" /></>,
  user: <><circle cx="8" cy="5.5" r="2.8" /><path d="M2.8 13.6c.6-2.4 2.7-3.8 5.2-3.8s4.6 1.4 5.2 3.8" /></>,
  trophy: <><path d="M5 2.5h6v4a3 3 0 0 1-6 0v-4zM5 3.5H2.8c0 2 .8 3.2 2.4 3.4M11 3.5h2.2c0 2-.8 3.2-2.4 3.4M8 9.5v2.3M5.5 13.5h5" /></>,
  pie: <><path d="M8 2v6h6a6 6 0 1 1-6-6z" /><path d="M10 2.3A5.9 5.9 0 0 1 13.7 6H10V2.3z" /></>,
  doc: <><path d="M4 2h5.5L12.5 5v9H4V2z" /><path d="M9.5 2v3h3M6.2 8.3h4M6.2 10.8h4" /></>,
  chart: <path d="M2.5 13.5h11M4.5 11V7.5M8 11V4M11.5 11V6" />,
  clock: <><circle cx="8" cy="8" r="6" /><path d="M8 4.8V8l2.2 1.5" /></>,
  more: <><circle cx="3.5" cy="8" r="1" fill="currentColor" /><circle cx="8" cy="8" r="1" fill="currentColor" /><circle cx="12.5" cy="8" r="1" fill="currentColor" /></>,
  globe: <><circle cx="8" cy="8" r="6" /><path d="M2 8h12M8 2c1.8 1.7 2.6 3.7 2.6 6S9.8 12.3 8 14c-1.8-1.7-2.6-3.7-2.6-6S6.200 3.7 8 2z" /></>,
  xlogo: <path d="M11.9 2h2l-4.4 5 5.2 7h-4L7.500 9.800 3.800 14H1.800l4.700-5.400L1.500 2h4.200l2.900 3.800L11.900 2zm-.7 10.800h1.100L5.200 3.100H4l7.200 9.700z" fill="currentColor" stroke="none" />,
  tg: <path d="M13.800 2.600L1.900 7.200c-.6.200-.6.700 0 .900l3 1 1.200 3.700c.1.400.6.500.9.200l1.700-1.600 3.100 2.300c.4.300.9.100 1-.4l2-10.100c.1-.5-.4-.9-1-.600zM6.300 9l5.300-3.300-4.100 4.200-.2 2.200L6.300 9z" fill="currentColor" stroke="none" />,
  flame: <path d="M8 1.800c.4 2.300 3.800 3.700 3.800 7.200a3.800 3.800 0 0 1-7.600 0c0-1.500.8-2.500 1.500-3.200.2 1.200.9 1.700 1.400 1.700C7.900 6.100 6.900 4 8 1.800z" />,
  spark: <path d="M8 1.500l1.500 4.400 4.500 1.600-4.500 1.600L8 13.500 6.500 9.100 2 7.500l4.500-1.600L8 1.500z" />,
  gift: <><rect x="2.500" y="6" width="11" height="7.500" rx="1.200" /><path d="M2 6h12M8 6v7.500M8 6C6 6 4.800 5.200 4.800 4S6.500 2.200 8 6zM8 6c2 0 3.200-.8 3.200-2S9.500 2.200 8 6z" /></>,
  menu: <path d="M2.500 5h11M2.500 11h11" />,
  plus: <path d="M8 3v10M3 8h10" />,
  minus: <path d="M3 8h10" />,
  swap: <path d="M4.500 2.500v11M2 11l2.500 2.500L7 11M11.500 13.500v-11M9 5l2.500-2.500L14 5" />,
  eye: <><path d="M1.500 8S4 3.500 8 3.500 14.500 8 14.500 8 12 12.500 8 12.500 1.500 8 1.500 8z" /><circle cx="8" cy="8" r="2" /></>,
  edit: <path d="M10.500 2.800l2.700 2.700L5.700 13H3v-2.700l7.500-7.500z" />,
  image: <><rect x="2" y="3" width="12" height="10" rx="2" /><circle cx="5.800" cy="6.600" r="1.100" /><path d="M2.500 11.500l3.200-3 2.300 2 2-1.700 3.500 3" /></>,
  filter: <path d="M2.500 4h11M4.500 8h7M6.500 12h3" />,
  share: <path d="M8 10V2.500M5 5l3-2.500L11 5M3 9.500V13h10V9.500" />,
  code: <path d="M5.500 4.500L2 8l3.500 3.500M10.500 4.500L14 8l-3.500 3.500" />,
};

export type IconName = keyof typeof P;

export function Ic({ n, className, nudge }: { n: string; className?: string; nudge?: boolean }) {
  return (
    <svg className={className ? `a-ic ${className}` : "a-ic"} data-nudge={nudge ? "" : undefined} viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {P[n] ?? null}
    </svg>
  );
}
