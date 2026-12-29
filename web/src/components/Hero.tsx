"use client";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { Icon } from "./Icons";
import { T, TH } from "./Lang";
import { Beat, LiveBlock, LiveOkb } from "./Live";
import { TopNav } from "./Nav";

/** 1. Hero: one photo; the word sits behind the building. The type comes in once the picture has loaded. */
export function Hero() {
  const img = useRef<HTMLImageElement>(null);
  const [ready, setReady] = useState(false);
  useEffect(() => {
    let done = false;
    const go = () => {
      if (done) return;
      done = true;
      requestAnimationFrame(() => requestAnimationFrame(() => setReady(true)));
      setTimeout(() => setReady(true), 500); // frames do not run in a background tab
    };
    const el = img.current;
    if (el?.complete) go();
    el?.addEventListener("load", go);
    el?.addEventListener("error", go);
    const t = setTimeout(go, 2500);
    return () => {
      el?.removeEventListener("load", go);
      el?.removeEventListener("error", go);
      clearTimeout(t);
    };
  }, []);

  return (
    <header className={ready ? "hero ready" : "hero"} id="top">
      <div className="hero-frame">
        <div className="art">
          <img ref={img} src="/assets/hero-desktop.jpg" width={2000} height={1125} alt="A concrete house on a concrete block under a storm sky, with the X Layer mark cast into the wall" fetchPriority="high" />
          <div className="art-sky" />
          <div className="word-anchor"><span className="word" aria-hidden="true">CAISSON</span></div>
          <img className="art-fg" src="/assets/hero-desktop.jpg" width={2000} height={1125} alt="" aria-hidden="true" />
        </div>
        <div className="hero-shade" />

        <TopNav />

        <div className="hero-foot">
          <div className="hero-copy">
            <h1><TH k="hero.h1" /></h1>
            <div className="hero-cta">
              <Link className="btn btn-orange" href="/app/launch"><span><T k="cta.launch" /></span><Icon id="i-arrow" /></Link>
              <a className="btn btn-cream" href="#launch"><T k="cta.how" /></a>
            </div>
          </div>
          <aside className="live" aria-label="X Layer, live">
            <div className="live-top">
              <img src="/assets/logos/xlayer.png" width={24} height={24} alt="" />
              <span>X Layer</span>
              <span className="live-pill"><Beat /><span><T k="live.live" /></span></span>
            </div>
            <dl>
              <div><dt><T k="live.block" /></dt><dd><LiveBlock /></dd></div>
              <div><dt><T k="live.okb" /></dt><dd><LiveOkb /></dd></div>
              <div><dt><T k="live.gas" /></dt><dd>≈ $0.001</dd></div>
            </dl>
            <p className="live-by"><img src="/assets/logos/okx.svg" width={20} height={20} alt="OKX" /><span><T k="live.by" /></span></p>
          </aside>
        </div>
      </div>
    </header>
  );
}
