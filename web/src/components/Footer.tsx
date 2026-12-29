import NextLink from "next/link";
import type { Key } from "@/lib/i18n";
import { Icon } from "./Icons";
import { SOCIAL } from "@/lib/social";
import { LangSwitch, T } from "./Lang";

type Link = { k: Key; href: string; icon?: string };
const PRODUCTS: Link[] = [
  { k: "nav.launch", href: "/app/launch", icon: "i-launch" },
  { k: "nav.trade", href: "/app/trade", icon: "i-trade" },
  { k: "nav.scan", href: "/app/scan", icon: "i-search" },
  { k: "nav.creators", href: "/app/creators", icon: "i-hub" },
  { k: "nav.boost", href: "/app/boost", icon: "i-boost" },
  { k: "nav.leader", href: "/app/leaderboard", icon: "i-board" },
];
const COLS: { h: Key; links: Link[] }[] = [
  { h: "f.product", links: [{ k: "nav.board", href: "/app" }, { k: "nav.launch", href: "/app/launch" }, { k: "nav.trade", href: "/app/trade" }, { k: "nav.scan", href: "/app/scan" }] },
  { h: "nav.creators", links: [{ k: "f.hub", href: "/app/creators" }, { k: "nav.boost", href: "/app/boost" }, { k: "nav.leader", href: "/app/leaderboard" }] },
  { h: "nav.more", links: [{ k: "nav.terms", href: "/app/terms" }, { k: "nav.docs", href: "/app/docs" }, { k: "nav.analytics", href: "/app/analytics" }] },
];

const A = ({ l, children }: { l: Link; children: React.ReactNode }) => <NextLink href={l.href}>{children}</NextLink>;

/** 7. Footer: one dark card warmed from below — the call to action on top, the product row, then the map. */
export function Footer() {
  return (
    <footer className="fwrap">
      <div className="fcard">
        <div className="fcta rv">
          <h2><T k="s7.h" /></h2>
          <NextLink className="btn btn-cream" href="/app/launch"><span><T k="cta.launch" /></span><Icon id="i-ur" /></NextLink>
          <p className="fcta-line"><img src="/assets/logos/xlayer.png" alt="" width={22} height={22} /><span><T k="s7.p" /></span></p>
        </div>

        <ul className="fprod">
          {PRODUCTS.map((l) => (
            <li key={l.k}><A l={l}><Icon id={l.icon!} /><T k={l.k} /></A></li>
          ))}
        </ul>

        <div className="fmain">
          <div className="fbrand">
            <a href="#top" aria-label="CAISSON, back to top"><img src="/assets/logos/caisson-mark.svg" alt="" width={88} height={56} /><span aria-hidden="true">CAISSON</span></a>
            <p><T k="f.tag" /></p>
          </div>
          <div className="fcols">
            {COLS.map((c) => (
              <div key={c.h}>
                <h3><T k={c.h} /></h3>
                <ul>{c.links.map((l) => <li key={l.k}><A l={l}><T k={l.k} /></A></li>)}</ul>
              </div>
            ))}
            <div>
              <h3><T k="f.social" /></h3>
              <ul>
                <li><a href={SOCIAL.x} target="_blank" rel="noreferrer" aria-label="CAISSON on X"><Icon id="i-x" />X</a></li>
                <li><a href={SOCIAL.github} target="_blank" rel="noreferrer" aria-label="CAISSON on GitHub"><Icon id="i-gh" />GitHub</a></li>
                <li><a href={`mailto:${SOCIAL.email}`}><Icon id="i-mail" />{SOCIAL.email}</a></li>
              </ul>
            </div>
          </div>
        </div>

        <div className="fbase">
          <span>© 2026 CAISSON</span>
          <p className="fbuilt"><img src="/assets/logos/okx.svg" alt="OKX" width={18} height={18} /><img src="/assets/logos/xlayer.png" alt="" width={18} height={18} /><T k="f.built" /></p>
          <LangSwitch />
          <a className="ftop" href="#top"><T k="f.top" /><Icon id="i-up" /></a>
        </div>
      </div>
    </footer>
  );
}
