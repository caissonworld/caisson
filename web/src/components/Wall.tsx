"use client";
import { useEffect, useRef } from "react";
import { Icon } from "./Icons";
import { T, TH, useLang } from "./Lang";
import { tr } from "@/lib/i18n";

/**
 * 4. Set in concrete: one long wall. On landscape screens it is pinned and vertical scroll walks it sideways
 * (transform only, one rAF per frame); on phones, portrait screens and with reduced motion it is a native swipe.
 */
export function Wall({ share }: { share: number | null }) {
  const { lang } = useLang();
  const wallRef = useRef<HTMLElement>(null);
  const pinRef = useRef<HTMLDivElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const trackRef = useRef<HTMLDivElement>(null);
  const barRef = useRef<HTMLElement>(null);

  useEffect(() => {
    const wall = wallRef.current, pin = pinRef.current, scroller = scrollRef.current, track = trackRef.current, barEl = barRef.current;
    if (!wall || !pin || !scroller || !track) return;
    const mq = window.matchMedia("(min-width: 700px) and (min-aspect-ratio: 1/1) and (prefers-reduced-motion: no-preference)");
    let travel = 0, pinned = false, queued = false;
    const bar = (p: number) => { if (barEl) barEl.style.transform = `scaleX(${p.toFixed(4)})`; };
    const walk = () => {
      queued = false;
      if (!pinned) return;
      const p = travel ? Math.min(1, Math.max(0, -wall.getBoundingClientRect().top / travel)) : 0;
      track.style.transform = `translate3d(${(-p * travel).toFixed(1)}px,0,0)`;
      bar(p);
    };
    const swiped = () => {
      const max = scroller.scrollWidth - scroller.clientWidth;
      bar(max > 0 ? scroller.scrollLeft / max : 0);
    };
    const measure = () => {
      pinned = mq.matches;
      wall.toggleAttribute("data-pin", pinned);
      if (!pinned) { wall.style.height = ""; track.style.transform = ""; swiped(); return; }
      travel = Math.max(0, track.scrollWidth - pin.clientWidth);
      wall.style.height = `${pin.offsetHeight + travel}px`;
      walk();
    };
    const onScroll = () => { if (pinned && !queued) { queued = true; requestAnimationFrame(walk); } };
    const onSwipe = () => { if (!pinned) swiped(); };
    window.addEventListener("scroll", onScroll, { passive: true });
    scroller.addEventListener("scroll", onSwipe, { passive: true });
    window.addEventListener("resize", measure);
    mq.addEventListener("change", measure);
    document.fonts?.ready.then(measure);
    measure();
    return () => {
      window.removeEventListener("scroll", onScroll);
      scroller.removeEventListener("scroll", onSwipe);
      window.removeEventListener("resize", measure);
      mq.removeEventListener("change", measure);
    };
  }, []);

  return (
    <section className="wall" id="rules" ref={wallRef}>
      <div className="wall-pin" ref={pinRef}>
        <div className="wall-scroll" ref={scrollRef}>
          <div className="wall-track" ref={trackRef}>
            <div className="wall-intro">
              <div>
                <h2><TH k="s4.h" /></h2>
                <p className="lede"><T k="s4.lede" /></p>
              </div>
              <span className="wall-hint" aria-hidden="true">
                <span className="h-scroll"><T k="s4.scroll" /></span>
                <span className="h-swipe"><T k="s4.swipe" /></span>
                <Icon id="i-arrow" />
              </span>
            </div>
            <div className="panel p-a"><span className="eng">1,000,000,000</span><p><TH k="s4.a" /></p></div>
            <div className="panel p-b"><span className="eng">∞</span><p><TH k="s4.b" /></p></div>
            <div className="panel p-c"><span className="eng">0</span><p><TH k="s4.c" /></p></div>
            <div className="panel p-d"><span className="eng">20%</span><p><TH k="s4.d" /> {share !== null && tr(lang, "s4.d.now").replace("{p}", `${share / 100}%`)} <T k="s4.d.wait" /></p></div>
          </div>
        </div>
        <div className="wall-prog" aria-hidden="true"><i ref={barRef} /></div>
      </div>
    </section>
  );
}
