import type { CSSProperties } from "react";
import { Icon } from "./Icons";
import { T } from "./Lang";
import { Beat, LiveBlock } from "./Live";

const d = (ms: number) => ({ "--d": `${ms}ms` }) as CSSProperties;

/** 5. Custody: a lime sheet laid over the end of the wall, read like a ledger. */
export function Custody() {
  return (
    <section className="custody" id="custody">
      <h2 className="rv"><T k="s5.h" /></h2>
      <ol className="ledger">
        <li className="rv" style={d(80)}>
          <span className="lg-logo">
            <img className="g" src="/assets/logos/rabby.svg" alt="Rabby" />
            <img className="g" src="/assets/logos/metamask.svg" alt="MetaMask" />
          </span>
          <b><T k="s5.1b" /></b>
          <p><T k="s5.1s" /></p>
          <span className="lg-tag"><Icon id="i-key" /><span><T k="s5.t1" /></span></span>
        </li>
        <li className="rv" style={d(150)}>
          <span className="lg-logo"><img className="raw" src="/assets/logos/caisson-mark.svg" alt="" /></span>
          <b>CAISSON</b>
          <p><T k="s5.2s" /></p>
          <span className="lg-tag"><span><T k="s5.t2" /></span><span className="mono">0</span></span>
        </li>
        <li className="rv" style={d(210)}>
          <span className="lg-logo"><img className="g" src="/assets/logos/uniswap.svg" alt="" /></span>
          <b>Uniswap v4</b>
          <p><T k="s5.3s" /></p>
          <span className="lg-tag"><Icon id="i-lock" /><span><T k="s5.t3" /></span></span>
        </li>
        <li className="rv" style={d(260)}>
          <span className="lg-logo"><img src="/assets/logos/xlayer.png" alt="" /></span>
          <b>X Layer</b>
          <p><T k="s5.4p" /></p>
          <span className="lg-tag"><Beat /><span><T k="live.block" /></span><span className="mono"><LiveBlock /></span></span>
        </li>
      </ol>
    </section>
  );
}
