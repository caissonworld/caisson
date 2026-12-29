"use client";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { Icon } from "./Icons";
import { LangSwitch, T } from "./Lang";

/** Links into the tools window carry data-tab; one listener for the whole page picks the tab. */
export const TAB_EVENT = "caisson:tab";

/** Page-wide clicks: links without an address yet carry data-soon; data-tab links switch the tools window. */
export function Clicks() {
  useEffect(() => {
    const on = (e: MouseEvent) => {
      const a = (e.target as Element | null)?.closest?.("a");
      if (!a) return;
      if (a.hasAttribute("data-soon")) e.preventDefault(); // app pages come after the landing
      const tab = a.getAttribute("data-tab");
      if (tab) window.dispatchEvent(new CustomEvent(TAB_EVENT, { detail: tab }));
    };
    document.addEventListener("click", on);
    return () => document.removeEventListener("click", on);
  }, []);
  return null;
}

export function TopNav() {
  const [sheet, setSheet] = useState(false);
  const sheetRef = useRef<HTMLDivElement>(null);
  const menuRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const click = (e: MouseEvent) => {
      const t = e.target as Node;
      if (sheetRef.current && !sheetRef.current.contains(t) && !menuRef.current?.contains(t)) setSheet(false);
      if ((t as Element).closest?.("a")) { setSheet(false); }
    };
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") { setSheet(false); }
    };
    document.addEventListener("click", click);
    document.addEventListener("keydown", key);
    return () => {
      document.removeEventListener("click", click);
      document.removeEventListener("keydown", key);
    };
  }, []);

  return (
    <>
      <nav className="top" aria-label="Main">
        <a className="brand" href="#top" aria-label="CAISSON"><img src="/assets/logos/caisson-mark.svg" width={63} height={40} alt="" /><span className="brand-word" aria-hidden="true">CAISSON</span></a>
        <div className="top-right">
          <LangSwitch />
          <Link className="btn btn-orange" href="/app"><T k="nav.open" /></Link>
          <button ref={menuRef} className="menu-btn" type="button" aria-label="Menu" aria-expanded={sheet} aria-controls="sheet" onClick={() => setSheet((v) => !v)}>
            <Icon id="i-menu" />
          </button>
        </div>
      </nav>

      <div className="sheet" id="sheet" ref={sheetRef} data-open={sheet ? "" : undefined}>
        <div className="sheet-links">
          <Link href="/app"><T k="nav.board" /></Link>
          <Link href="/app/explore"><T k="nav.explore" /></Link>
          <a href="#launch"><T k="nav.launch" /></a>
          <a href="#tools" data-tab="trade"><T k="nav.trade" /></a>
          <a href="#tools" data-tab="scan"><T k="nav.scan" /></a>
          <a href="#tools" data-tab="creators"><T k="nav.creators" /></a>
          <Link href="/app/leaderboard"><T k="nav.leader" /></Link>
          <Link href="/app/portfolio"><T k="nav.portfolio" /></Link>
        </div>
        <Link className="btn btn-orange" href="/app"><T k="nav.open" /></Link>
      </div>
    </>
  );
}

/** Phones only: small bar (logo + launch) that appears once the hero has mostly scrolled away. */
export function MiniBar() {
  const [on, setOn] = useState(false);
  useEffect(() => {
    const hero = document.getElementById("top");
    if (!hero || !("IntersectionObserver" in window)) return;
    const io = new IntersectionObserver((es) => setOn(es[0].intersectionRatio < 0.25), { threshold: [0, 0.25, 0.5] });
    io.observe(hero);
    return () => io.disconnect();
  }, []);
  return (
    <div className="mini" id="mini" data-on={on ? "" : undefined}>
      <a href="#top" aria-label="CAISSON, back to top"><img src="/assets/logos/caisson-mark.svg" width={41} height={26} alt="" /></a>
      <Link className="btn btn-orange btn-sm" href="/app/launch"><T k="cta.launch" /></Link>
    </div>
  );
}
