/** One hidden sprite: the engraving filter for the concrete wall plus the small icons used across the page. */
export function Sprite() {
  return (
    <svg width="0" height="0" style={{ position: "absolute" }} aria-hidden="true">
      <defs>
        <filter id="engrave" colorInterpolationFilters="sRGB" x="-5%" y="-5%" width="110%" height="110%">
          <feOffset in="SourceAlpha" dx="3" dy="4" result="off" />
          <feGaussianBlur in="off" stdDeviation="2.2" result="blur" />
          <feComposite in="SourceAlpha" in2="blur" operator="out" result="inner" />
          <feFlood floodColor="#080605" floodOpacity=".7" />
          <feComposite in2="inner" operator="in" result="shadow" />
          <feOffset in="SourceAlpha" dx="1.5" dy="1.5" result="o2" />
          <feComposite in="o2" in2="SourceAlpha" operator="out" result="lipA" />
          <feFlood floodColor="#eee2d6" floodOpacity=".45" />
          <feComposite in2="lipA" operator="in" result="lip" />
          <feMerge>
            <feMergeNode in="SourceGraphic" />
            <feMergeNode in="shadow" />
            <feMergeNode in="lip" />
          </feMerge>
        </filter>
        <symbol id="i-arrow" viewBox="0 0 16 16"><path d="M3 8h10M9 4l4 4-4 4" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" /></symbol>
        <symbol id="i-chev" viewBox="0 0 12 12"><path d="M3 4.5l3 3 3-3" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" /></symbol>
        <symbol id="i-menu" viewBox="0 0 20 20"><path d="M3 7h14M3 13h14" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" /></symbol>
        <symbol id="i-plus" viewBox="0 0 22 22"><path d="M11 4v14M4 11h14" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" /></symbol>
        <symbol id="i-search" viewBox="0 0 16 16"><circle cx="7" cy="7" r="4.6" fill="none" stroke="currentColor" strokeWidth="1.7" /><path d="M10.6 10.6L14 14" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" /></symbol>
        <symbol id="i-x" viewBox="0 0 24 24"><path fill="currentColor" d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z" /></symbol>
        <symbol id="i-lock" viewBox="0 0 16 16"><rect x="3" y="7" width="10" height="7.5" rx="1.8" fill="currentColor" /><path d="M5.2 7V5.2a2.8 2.8 0 0 1 5.6 0V7" fill="none" stroke="currentColor" strokeWidth="1.7" /></symbol>
        <symbol id="i-key" viewBox="0 0 16 16"><circle cx="5" cy="8" r="3.2" fill="none" stroke="currentColor" strokeWidth="1.7" /><path d="M8.2 8H14.5M12 8v2.6M14.2 8v1.8" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" /></symbol>
        <symbol id="i-launch" viewBox="0 0 16 16"><path d="M8 13V3M4 7l4-4 4 4M3 14.5h10" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" /></symbol>
        <symbol id="i-trade" viewBox="0 0 16 16"><path d="M4 2v12M8 4v9M12 1.5v10" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" /><rect x="2.6" y="5" width="2.8" height="5" rx=".8" fill="currentColor" /><rect x="6.6" y="6.5" width="2.8" height="4" rx=".8" fill="currentColor" /><rect x="10.6" y="3" width="2.8" height="5.5" rx=".8" fill="currentColor" /></symbol>
        <symbol id="i-hub" viewBox="0 0 16 16"><circle cx="8" cy="8" r="6" fill="none" stroke="currentColor" strokeWidth="1.6" /><path d="M8 4.8v6.4M6.2 6.6c0-.9.8-1.4 1.8-1.4s1.8.5 1.8 1.3c0 1.9-3.6.9-3.6 2.8 0 .8.8 1.4 1.8 1.4s1.8-.5 1.8-1.4" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" /></symbol>
        <symbol id="i-boost" viewBox="0 0 16 16"><path d="M9.2 1.5L3.5 9h4l-1 5.5L12.5 7h-4l.7-5.5z" fill="currentColor" /></symbol>
        <symbol id="i-board" viewBox="0 0 16 16"><path d="M3 14V9M8 14V3M13 14V6.5" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" /></symbol>
        <symbol id="i-ur" viewBox="0 0 16 16"><path d="M5 11l6-6M6 5h5v5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" /></symbol>
        <symbol id="i-gh" viewBox="0 0 24 24"><path fill="currentColor" d="M12 .5a11.5 11.5 0 0 0-3.64 22.41c.58.1.79-.25.79-.56v-2c-3.2.7-3.88-1.37-3.88-1.37-.53-1.33-1.28-1.69-1.28-1.69-1.05-.71.08-.7.08-.7 1.16.08 1.77 1.19 1.77 1.19 1.03 1.77 2.7 1.26 3.36.96.1-.75.4-1.26.73-1.55-2.55-.29-5.24-1.28-5.24-5.68 0-1.26.45-2.28 1.19-3.09-.12-.29-.52-1.46.11-3.05 0 0 .97-.31 3.17 1.18a11 11 0 0 1 5.77 0c2.2-1.49 3.17-1.18 3.17-1.18.63 1.59.23 2.76.11 3.05.74.81 1.19 1.83 1.19 3.09 0 4.41-2.69 5.39-5.26 5.67.41.36.78 1.06.78 2.14v3.17c0 .31.21.67.8.56A11.5 11.5 0 0 0 12 .5z" /></symbol>
        <symbol id="i-mail" viewBox="0 0 16 16"><path d="M2.5 4h11v8h-11zM2.8 4.3 8 8.6l5.2-4.3" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" /></symbol>
        <symbol id="i-up" viewBox="0 0 16 16"><path d="M8 13V3M4 7l4-4 4 4" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" /></symbol>
      </defs>
    </svg>
  );
}

export function Icon({ id, className }: { id: string; className?: string }) {
  return (
    <svg aria-hidden="true" className={className}>
      <use href={`#${id}`} />
    </svg>
  );
}
