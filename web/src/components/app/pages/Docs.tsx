"use client";
import { useEffect, useState, type CSSProperties } from "react";
import { useApi } from "@/lib/app/api";
import { bps } from "@/lib/app/format";
import { useT } from "@/lib/app/i18n";
import type { Terms } from "@/lib/app/types";
import { Ic } from "../icons";
import { Btn } from "../ui";

const SECTIONS = [
  ["what", "What CAISSON is"],
  ["launch", "Launching a coin"],
  ["kinds", "Standard and dividend coins"],
  ["tax", "The trade tax"],
  ["first", "Anti-sniper rule and first buy"],
  ["trade", "Trading"],
  ["affiliate", "Affiliates"],
  ["any", "Any token on X Layer"],
  ["graduated", "Graduated"],
  ["scan", "Scan"],
  ["boost", "Boost"],
  ["terms", "What CAISSON takes"],
  ["risk", "Risks"],
] as const;

export function Docs() {
  const t = useT();
  const { data: terms } = useApi<Terms>("/terms", 60000);
  const stocks = (terms?.quotes ?? []).filter((q) => q.kind === "stock" && q.enabled).map((q) => q.name ?? q.symbol ?? "");
  const memes = (terms?.quotes ?? []).filter((q) => q.kind === "meme" && q.enabled).map((q) => `${q.symbol} (${q.name})`);
  const [here, setHere] = useState<string>("what");
  useEffect(() => {
    const io = new IntersectionObserver(
      (es) => { for (const e of es) if (e.isIntersecting) setHere(e.target.id); },
      { rootMargin: "-20% 0px -65% 0px" },
    );
    document.querySelectorAll(".a-doc").forEach((el) => io.observe(el));
    return () => io.disconnect();
  }, []);
  const share = bps(terms?.platformShareBps ?? 0);
  return (
    <div className="a-page">
      <div className="a-pagehead">
        <div>
          <h1 className="a-h1">{t("How CAISSON works")}</h1>
          <p className="a-sub">{t("Short and plain. Everything here is enforced by the contracts on X Layer, not by a promise.")}</p>
        </div>
        <Btn kind="primary" href="/app/launch" arrow>{t("Launch a coin")}</Btn>
      </div>
      <div className="a-docs">
        <nav className="a-toc" aria-label={t("Contents")}>
          {SECTIONS.filter(([id]) => id !== "affiliate" || terms?.contracts.affiliate).map(([id, label]) => <a key={id} href={`#${id}`} aria-current={here === id ? "true" : undefined}>{t(label)}</a>)}
        </nav>
        <div>
          <section className="a-doc" id="what">
            <h2>{t("What CAISSON is")}</h2>
            <p>{t("CAISSON is a place to launch a coin on X Layer, the OKX chain, and to trade, check and manage coins after they launch. A coin goes straight into its own Uniswap v4 pool. CAISSON never holds your money: every action is a transaction you sign in your own wallet.")}</p>
          </section>
          <section className="a-doc" id="launch">
            <h2>{t("Launching a coin")}</h2>
            <p>{t("Launching is free. You pay only the network gas, about a tenth of a cent. One confirmation does all of this:")}</p>
            <div className="a-fig">
              <div className="a-cols" style={{ "--n": 4, gap: 10 } as CSSProperties}>
                {[["coins", t("Mints 1,000,000,000 coins. No more can ever be made.")], ["candles", t("Opens a Uniswap v4 pool at the market cap you chose.")], ["lock", t("Locks the liquidity. Nobody can pull it out, ever.")], ["check", t("Fixes the terms: tax, split, name, ticker, image.")]].map(([ic, text], i) => (
                  <div key={i} style={{ display: "grid", gap: 8 }}>
                    <span className="a-avatar" style={{ "--s": "36px", background: "#fff" } as CSSProperties}><Ic n={ic!} /></span>
                    <span style={{ fontSize: 13.5 }}>{text}</span>
                  </div>
                ))}
              </div>
            </div>
            <p>{t("The coin has no owner, no minting, no pausing, no wallet blocking and no transfer tax. Sending it to a friend costs only gas.")}</p>
          </section>
          <section className="a-doc" id="kinds">
            <h2>{t("Standard and dividend coins")}</h2>
            <ul>
              <li>{terms?.platformShareBps ? t("Standard coin: the trade tax is paid to the creator, after CAISSON's part ({p} of the tax for coins launched now).", { p: share }) : t("Standard coin: the trade tax is paid to the creator.")}</li>
              <li>{t("Dividend coin: the creator picks a split between holders, a buyback that burns coins, and themselves. Holders are paid in the asset the coin is priced in, in proportion to what they hold, and claim whenever they like.")}</li>
            </ul>
            {stocks.length > 0 && <p>{t("A coin is priced in OKB, USDC or a tokenised stock. Stocks open for new launches right now: {list}. A buyer can still pay with OKB: the trade swaps it into the stock token on the way in. Stock tokens are issued by a third party, not by CAISSON; the issuer decides who may hold them and can pause or freeze them.", { list: stocks.join(", ") })}</p>}
            {memes.length > 0 && <p>{t("A coin can also be priced in a meme coin of X Layer. Open for new launches right now: {list}. Buyers can pay with OKB here too. These coins are made by others, not by CAISSON. Their price can rise or fall fast, and the dollar price of a coin paired with one moves with it, as does the value of the tax and dividends paid in it.", { list: memes.join(", ") })}</p>}
            <p>{t("The pool itself, the burn address and CAISSON's contracts never receive dividends: only wallets that hold the coin do.")}</p>
          </section>
          <section className="a-doc" id="tax">
            <h2>{t("The trade tax")}</h2>
            <p>{t("Each coin has one tax, from 1% to 5%, the same on buys and sells. It is taken in the asset the coin is priced in, never in the coin itself, so the tax never sells coins into the chart. It cannot be changed after launch, by anyone.")}</p>
            <div className="a-fig">
              <div className="a-split" style={{ height: 14 }}><i data-k="creator" style={{ flexGrow: 30 }} /><i data-k="holders" style={{ flexGrow: 50 }} /><i data-k="burn" style={{ flexGrow: 20 }} /></div>
              <span style={{ fontSize: 13.5 }}>{t("Example of a dividend coin: 50% to holders, 20% to buyback and burn, 30% to the creator.")}</span>
            </div>
          </section>
          <section className="a-doc" id="first">
            <h2>{t("Anti-sniper rule and first buy")}</h2>
            <p>{t("The creator can switch on the anti-sniper rule at launch. For the first 2 minutes, a single transaction can then buy at most 1% of the supply, so one bot cannot take a large share in the first block. The switch is shown on every coin page and cannot be changed later.")}</p>
            <p>{t("The creator may also buy inside the launch transaction, before anyone else and without tax. That first buy is capped (about 1 OKB or 1.8 OKB depending on the opening market cap) and is always visible on the coin page.")}</p>
          </section>
          <section className="a-doc" id="trade">
            <h2>{t("Trading")}</h2>
            <p>{t("Buys and sells go through the official Uniswap Universal Router. Buying with OKB is one transaction. Selling, or buying with USDC, needs a one-time approval for that token and then a free signature. The amount you see already includes the trade tax, and the trade is cancelled if the price moves past your slippage limit.")}</p>
            <p>{t("You can also pay with ETH, BNB, USDC or USDT that you hold on Base, BNB Chain, Arbitrum or Ethereum. It takes two confirmations. The first one sends your money through LI.FI, and it arrives as OKB in your own X Layer wallet, usually in under a minute. The second one buys the coin with that OKB. CAISSON never holds the money and adds no fee. LI.FI and the bridge it picks keep a small part, which you see before you confirm.")}</p>
          </section>
          {terms?.contracts.affiliate ? (
            <section className="a-doc" id="affiliate">
              <h2>{t("Affiliates")}</h2>
              <p>{t("A creator can share 10% to 50% of their own part of the trade tax with people who bring traders. It is closed until the creator opens it for a coin in Creator Center, and older coins can join too.")}</p>
              <ul>
                <li>{t("Anyone with a wallet can copy a link on the coin page or on the Affiliate page.")}</li>
                <li>{t("The first buy someone makes through a link ties them to that wallet, for that coin. Their later buys and sells on CAISSON count as well.")}</li>
                <li>{t("The trader pays the same tax as always. The affiliate's part comes out of the creator's part. Holders, the buyback and CAISSON are not affected, and CAISSON takes nothing from it.")}</li>
                <li>{t("Earnings are booked in the same transaction as the trade and wait in the affiliate contract until they are claimed. They are paid in the asset the coin is priced in.")}</li>
                <li>{t("The creator can change the share for later trades or close it. What was earned before stays with the affiliate.")}</li>
              </ul>
              <p>{t("Trades made on other sites, and your own trades through your own link, do not count. While it is open, the affiliate contract holds the coin's creator role for the creator and gives it back when they close it.")}</p>
              <div><Btn kind="line" href="/app/affiliate" arrow>{t("Coins that share with you")}</Btn></div>
            </section>
          ) : null}
          <section className="a-doc" id="any">
            <h2>{t("Any token on X Layer")}</h2>
            <p>{t("Trade lists every token with a Uniswap pool on X Layer. For tokens that were not launched here, CAISSON takes 0.5% of the trade in OKB or USDC. It is shown before you sign and is part of the same transaction: there is no CAISSON contract in between and nothing to deposit. Before you buy, the page simulates a buy and a sell to show whether both go through and what they cost.")}</p>
            <div><Btn kind="line" href="/app/trade" arrow>{t("Trade")}</Btn></div>
          </section>
          <section className="a-doc" id="graduated">
            <h2>{t("Graduated")}</h2>
            <p>{t("A coin is marked Graduated when its market cap first reaches about $60K. It is only a badge. Nothing moves and nothing unlocks: the coin keeps trading in the same pool with the same terms.")}</p>
          </section>
          <section className="a-doc" id="scan">
            <h2>{t("Scan")}</h2>
            <p>{t("Scan checks any X Layer token: who controls the contract, whether it can mint, pause or block wallets, how deep and how locked the liquidity is, and how the supply is spread. It reports what it finds. When it finds nothing it says Unknown, because not finding something is not proof that it is absent.")}</p>
          </section>
          <section className="a-doc" id="boost">
            <h2>{t("Boost")}</h2>
            <p>{t("There are three spotlight slots on the Board. Anyone can pay in OKB to put a CAISSON coin in a slot for 1, 6 or 24 hours. Boosted coins always carry a Boosted label. A boost changes where a coin is shown; it does nothing to the coin or its price, and it is not refundable.")}</p>
          </section>
          <section className="a-doc" id="terms">
            <h2>{t("What CAISSON takes")}</h2>
            <p>{t("Right now CAISSON takes {p} of the trade tax on newly launched coins. That share is read when a coin launches and locked into it for good. It can only change for coins launched later, never above 20% of the tax, and an increase takes effect 48 hours after it is announced on chain.", { p: share })}</p>
            <p>{t("Trades of tokens that were not launched on CAISSON cost 0.5%, paid in OKB or USDC inside the trade.")}</p>
            <div><Btn kind="line" href="/app/terms" arrow>{t("See the terms and their history")}</Btn></div>
          </section>
          <section className="a-doc" id="risk">
            <h2>{t("Risks")}</h2>
            <ul>
              <li>{t("New coins are very volatile. A coin's price can fall to almost nothing, quickly.")}</li>
              <li>{t("A creator, or any early buyer, can sell what they hold at any time.")}</li>
              <li>{t("Dividends depend on trading. No trading means no dividends.")}</li>
              <li>{t("Anyone can launch a coin with any name or picture. Always check the address.")}</li>
              <li>{t("Nothing on CAISSON is financial advice.")}</li>
            </ul>
          </section>
        </div>
      </div>
    </div>
  );
}
