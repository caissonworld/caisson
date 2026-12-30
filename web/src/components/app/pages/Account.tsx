"use client";
import Link from "next/link";
import { useEffect, useRef, useState, type CSSProperties } from "react";
import type { Hex } from "viem";
import { api, refresh, useApi, useNow } from "@/lib/app/api";
import { hookAbi } from "@/lib/app/chain";
import { ago, compact, dateTime, quoteAmount, quoteDecimals, quoteUsdOf, tokens, units, usd } from "@/lib/app/format";
import { plural, useT } from "@/lib/app/i18n";
import { cleanLinks, cleanText, profileMessage } from "@/lib/app/profile";
import type { Claim, Coin, CreatorView, Portfolio as PortfolioData, Trade } from "@/lib/app/types";
import { BoostModal } from "../Boost";
import { coinHref } from "../coin";
import { CoinName } from "../Official";
import { Ic } from "../icons";
import { toast } from "../toast";
import { Addr, Avatar, Btn, Change, CountUp, Empty, Modal, QuoteLogo, Sk, Tabs } from "../ui";
import { errorText, useTx, useWallet, xlayer } from "../wallet";

function ConnectGate({ icon, title, points }: { icon: string; title: string; points: [string, string, string][] }) {
  const t = useT();
  const { openModal } = useWallet();
  return (
    <>
      <div className="a-cols" style={{ "--n": points.length } as CSSProperties}>
        {points.map(([ic, head, body]) => (
          <div key={head} className="a-soft" style={{ padding: 18, display: "grid", gap: 8 }}>
            <span className="a-avatar" style={{ "--s": "38px", background: "#fff" } as CSSProperties}><Ic n={ic} /></span>
            <b style={{ fontWeight: 650 }}>{head}</b>
            <span className="a-sub" style={{ fontSize: 13.5 }}>{body}</span>
          </div>
        ))}
      </div>
      <Empty icon={icon} title={title}><Btn kind="dark" icon="wallet" onClick={openModal}>{t("Connect wallet")}</Btn></Empty>
    </>
  );
}

function ClaimBtn({ coin, fn, amount, label, kind = "dark" }: { coin: Coin; fn: "claimCreatorFees" | "claimDividends"; amount: bigint; label: string; kind?: "dark" | "lime" }) {
  const t = useT();
  const { d, pub } = useWallet();
  const tx = useTx();
  return (
    <Btn
      kind={kind}
      size="s"
      step={tx.step}
      disabled={amount === 0n}
      onClick={() =>
        void tx.run(`${label} · $${coin.symbol}`, async (cl) => {
          await pub.simulateContract({ account: cl.account!, abi: hookAbi, address: d.hook, functionName: fn, args: [coin.address] });
          return cl.writeContract({ account: cl.account!, chain: xlayer, abi: hookAbi, address: d.hook, functionName: fn, args: [coin.address] });
        }, t("Paid to your wallet"))
      }
    >
      {t("Claim")}
    </Btn>
  );
}

/** Links and description can be changed after launch: the creator signs the new values, nothing goes on chain. */
function EditProfile({ coin, onClose }: { coin: Coin; onClose: () => void }) {
  const t = useT();
  const w = useWallet();
  const [links, setLinks] = useState({ website: coin.links.website ?? "", x: coin.links.x ?? "", telegram: coin.links.telegram ?? "" });
  const [description, setDescription] = useState(coin.description ?? "");
  const [busy, setBusy] = useState(false);
  const save = async () => {
    const clean = cleanLinks(links);
    if (typeof clean === "string") return toast({ kind: "fail", title: t("Check the links"), text: clean });
    const text = cleanText(description);
    const cl = await w.signer();
    if (!cl) return;
    setBusy(true);
    const id = toast({ kind: "wallet", title: t("Update profile"), text: t("Sign the message in your wallet (no gas)") });
    try {
      const timestamp = Math.floor(Date.now() / 1000);
      const signature = await cl.signMessage({ account: cl.account!, message: profileMessage(coin.address, { links: clean, description: text, timestamp }) });
      await api(`/profile/${coin.address}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ links: clean, description: text, timestamp, signature }) });
      toast({ id, kind: "ok", title: t("Update profile"), text: t("Saved") });
      refresh("/coins");
      refresh("/creator");
      onClose();
    } catch (e) {
      toast({ id, kind: "fail", title: t("Update profile"), text: errorText(e) });
    } finally {
      setBusy(false);
    }
  };
  return (
    <div style={{ display: "grid", gap: 14 }}>
      <div className="a-row" style={{ gap: 12 }}><Avatar src={coin.image} size={44} /><div><b style={{ fontWeight: 650 }}>{coin.name}</b><div className="a-mono a-mute" style={{ fontSize: 12 }}>${coin.symbol}</div></div></div>
      {(["website", "x", "telegram"] as const).map((k) => (
        <label key={k} className="a-field">
          <span className="a-label">{k === "website" ? t("Website") : k === "x" ? "X" : "Telegram"}</span>
          <span className="a-inwrap"><span className="a-pre"><Ic n={k === "website" ? "globe" : k === "x" ? "xlogo" : "tg"} /></span><input className="a-input" value={links[k]} placeholder={k === "website" ? "https://" : "@handle"} onChange={(e) => setLinks({ ...links, [k]: e.target.value })} /></span>
        </label>
      ))}
      <label className="a-field">
        <span className="a-label">{t("Description")}<small>{description.length}/280</small></span>
        <textarea className="a-input" value={description} maxLength={280} onChange={(e) => setDescription(e.target.value)} />
      </label>
      <p className="a-hint">{t("Name, ticker, image and the coin's terms are fixed on chain and cannot be edited.")}</p>
      <Btn kind="dark" size="l" block busy={busy} onClick={() => void save()}>{t("Sign and save")}</Btn>
    </div>
  );
}

/** A 1200x630 card for sharing on X, drawn in the browser and saved as a PNG. */
function ShareCard({ coin }: { coin: Coin }) {
  const t = useT();
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const cv = ref.current;
    if (!cv) return;
    const g = cv.getContext("2d")!;
    const W = 1200, H = 630;
    const paint = (img: HTMLImageElement | null) => {
      g.fillStyle = "#1C1613"; g.fillRect(0, 0, W, H);
      const grad = g.createRadialGradient(W, 0, 0, W, 0, 900);
      grad.addColorStop(0, "rgba(238,115,40,.34)"); grad.addColorStop(1, "rgba(238,115,40,0)");
      g.fillStyle = grad; g.fillRect(0, 0, W, H);
      const x = 80, y = 96, s = 200;
      g.save(); g.beginPath(); g.roundRect(x, y, s, s, 48); g.clip();
      if (img) g.drawImage(img, x, y, s, s); else { g.fillStyle = "#3A302A"; g.fillRect(x, y, s, s); }
      g.restore();
      g.fillStyle = "#F3EAE2"; g.textBaseline = "alphabetic";
      g.font = '700 76px Archivo, system-ui, sans-serif'; g.fillText(coin.name.slice(0, 20), 320, 180);
      g.fillStyle = "rgba(243,234,226,.62)"; g.font = '500 40px "JetBrains Mono", monospace'; g.fillText(`$${coin.symbol}`, 322, 244);
      g.fillStyle = "#C8F24C"; g.font = '700 132px "JetBrains Mono", monospace'; g.fillText(usd(coin.mcapUsd), 76, 452);
      g.fillStyle = "rgba(243,234,226,.62)"; g.font = '500 34px Archivo, system-ui, sans-serif'; g.fillText("market cap", 82, 506);
      const up = coin.change24h >= 0;
      g.fillStyle = up ? "#7DE3A8" : "#FF9B9E"; g.font = '600 44px "JetBrains Mono", monospace';
      g.fillText(`${up ? "+" : ""}${Math.abs(coin.change24h) >= 1000 ? Math.round(coin.change24h) : coin.change24h.toFixed(1)}% 24h`, 760, 452);
      g.fillStyle = "#F3EAE2"; g.font = '500 34px Archivo, system-ui, sans-serif'; g.fillText(`${compact(coin.holders)} holders · tax ${coin.taxBps / 100}%${coin.dividend ? " · pays dividends" : ""}`, 760, 506);
      g.fillStyle = "#EE7328"; g.fillRect(0, H - 64, W, 64);
      g.fillStyle = "#1a0d05"; g.font = '800 30px Archivo, system-ui, sans-serif'; g.fillText("CAISSON", 80, H - 22);
      g.font = '500 26px Archivo, system-ui, sans-serif'; g.textAlign = "right"; g.fillText("Launched on X Layer · liquidity locked", W - 80, H - 23); g.textAlign = "left";
    };
    paint(null);
    if (coin.image) {
      const img = new Image();
      img.onload = () => paint(img);
      img.src = coin.image;
    }
  }, [coin]);
  const save = () => {
    const a = document.createElement("a");
    a.download = `${coin.symbol.toLowerCase()}-caisson.png`;
    a.href = ref.current!.toDataURL("image/png");
    a.click();
  };
  const url = typeof window === "undefined" ? "" : `${window.location.origin}${coinHref(coin.address)}`;
  return (
    <div style={{ display: "grid", gap: 14 }}>
      <canvas ref={ref} width={1200} height={630} style={{ width: "100%", height: "auto", borderRadius: 16, display: "block" }} />
      <div className="a-two">
        <Btn kind="dark" block icon="down" onClick={save}>{t("Save image")}</Btn>
        <Btn kind="soft" block icon="xlogo" href={`https://x.com/intent/post?text=${encodeURIComponent(`$${coin.symbol} is live on CAISSON (X Layer)`)}&url=${encodeURIComponent(url)}`}>{t("Post on X")}</Btn>
      </div>
    </div>
  );
}

export function Creators() {
  const t = useT();
  const { address } = useWallet();
  const now = useNow(5);
  const { data } = useApi<CreatorView>(address ? `/creator/${address}` : null, 8000);
  const [edit, setEdit] = useState<Coin | null>(null);
  const [share, setShare] = useState<Coin | null>(null);
  const [boost, setBoost] = useState<Coin | null>(null);
  // "Edit profile" on a coin page links here with ?edit=0x…: open that coin's form once.
  useEffect(() => {
    const want = new URLSearchParams(location.search).get("edit")?.toLowerCase();
    const c = want ? data?.coins.find((x) => x.address.toLowerCase() === want) : undefined;
    if (!c) return;
    setEdit(c);
    history.replaceState(null, "", location.pathname);
  }, [data]);
  return (
    <div className="a-page">
      <div className="a-pagehead">
        <div>
          <h1 className="a-h1">{t("Creator hub")}</h1>
          <p className="a-sub">{t("Everything for the coins you launched: claim your trade tax, keep the profile fresh, and bring buyers in.")}</p>
        </div>
        <Btn kind="primary" href="/app/launch" icon="rocket">{t("Launch a coin")}</Btn>
      </div>
      {!address ? (
        <ConnectGate
          icon="user"
          title={t("Connect the wallet you launched with")}
          points={[
            ["coins", t("Claim whenever you like"), t("Your share of the trade tax builds up in the asset your coin is priced in and is yours to claim at any time.")],
            ["edit", t("Edit links and description"), t("Sign a message to update them. The name, ticker and terms stay fixed.")],
            ["share", t("Share and boost"), t("Make a card for X in one click, or put your coin in a spotlight slot.")],
          ]}
        />
      ) : !data ? (
        <><Sk h={86} r={20} /><Sk h={280} r={20} /></>
      ) : data.coins.length === 0 ? (
        <Empty icon="rocket" title={t("You have not launched a coin yet")}>{t("Launching is free: you only pay gas.")}<Btn kind="primary" href="/app/launch" arrow>{t("Launch your first coin")}</Btn></Empty>
      ) : (
        <>
          <dl className="a-statline">
            <div><dt>{t("Earned, all time")}</dt><dd><CountUp value={data.earnedUsd} format={usd} /></dd><small>{t("creator tax")}</small></div>
            <div><dt>{t("Ready to claim")}</dt><dd className="a-up"><CountUp value={data.unclaimedUsd} format={usd} /></dd><small>{t("across {n} coins", { n: data.coins.length })}</small></div>
            <div><dt>{t("Holders")}</dt><dd>{compact(data.coins.reduce((s, c) => s + c.holders, 0))}</dd><small>{t("on all your coins")}</small></div>
            <div><dt>{t("24h volume")}</dt><dd>{usd(data.coins.reduce((s, c) => s + c.volume24hUsd, 0))}</dd><small>{t("on all your coins")}</small></div>
          </dl>
          <div className="a-tablewrap">
            <table className="a-table">
              <thead><tr><th>{t("Coin")}</th><th>{t("Market cap")}</th><th>{t("24h")}</th><th>{t("24h volume")}</th><th>{t("Holders")}</th><th>{t("Earned")}</th><th>{t("To claim")}</th><th /></tr></thead>
              <tbody>
                {data.coins.map((c) => {
                  const owed = c.unclaimed ? BigInt(c.unclaimed) : 0n;
                  return (
                    <tr key={c.address}>
                      <td>
                        <Link href={coinHref(c.address)} className="a-cellcoin">
                          <Avatar src={c.image} size={38} />
                          <span><CoinName c={c} /><small className="a-row" style={{ gap: 4 }}><QuoteLogo symbol={c.quoteSymbol} />${c.symbol} · {now ? ago(c.createdAt, now) : ""}</small></span>
                        </Link>
                      </td>
                      <td>{usd(c.mcapUsd)}</td>
                      <td><Change value={c.change24h} /></td>
                      <td>{usd(c.volume24hUsd)}</td>
                      <td>{compact(c.holders)}</td>
                      <td>{quoteAmount(c.creatorEarned, c.quote)}</td>
                      <td><b>{quoteAmount(owed, c.quote)}</b><div className="a-mute" style={{ fontSize: 11.5 }}>{usd(c.unclaimedUsd ?? 0)}</div></td>
                      <td>
                        <span className="a-row" style={{ justifyContent: "flex-end", gap: 6 }}>
                          <ClaimBtn coin={c} fn="claimCreatorFees" amount={owed} label={t("Claim creator tax")} />
                          <Btn kind="soft" size="s" icon="edit" title={t("Edit profile")} onClick={() => setEdit(c)}>{t("Edit")}</Btn>
                          <Btn kind="soft" size="s" icon="share" title={t("Share card")} onClick={() => setShare(c)}>{t("Share")}</Btn>
                          <Btn kind="soft" size="s" icon="bolt" title={t("Boost")} onClick={() => setBoost(c)}>{t("Boost")}</Btn>
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <div className="a-panel">
            <div className="a-panel-head"><h2 className="a-h3">{t("Claims")}</h2></div>
            <div className="a-panel-body">
              {data.claims.length === 0 ? <p className="a-hint">{t("Nothing claimed yet.")}</p> : (
                <div className="a-timeline">
                  {data.claims.slice(0, 12).map((c) => (
                    <div key={c.id} className="a-tl">
                      <span className="a-pill" data-tone="up"><Ic n="check" />{t("Claimed")}</span>
                      <b className="a-mono">{quoteAmount(c.amount, c.quote)}</b>
                      <span className="a-row a-mute" style={{ fontSize: 12.5 }}>{dateTime(c.timestamp)}<Addr a={c.txHash} tx /></span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </>
      )}
      <Modal open={!!edit} onClose={() => setEdit(null)} title={t("Edit profile")} width={460}>{edit ? <EditProfile coin={edit} onClose={() => setEdit(null)} /> : null}</Modal>
      <Modal open={!!share} onClose={() => setShare(null)} title={t("Share card")} width={560}>{share ? <ShareCard coin={share} /> : null}</Modal>
      {boost ? <BoostModal open onClose={() => setBoost(null)} coin={boost} /> : null}
    </div>
  );
}

export function Portfolio() {
  const t = useT();
  const { address } = useWallet();
  const now = useNow(5);
  const { data } = useApi<PortfolioData>(address ? `/portfolio/${address}` : null, 8000);
  const [tab, setTab] = useState<"trades" | "claims">("trades");
  const coinOf = (a: Hex | null) => data?.positions.find((p) => p.coin.address === a)?.coin;
  return (
    <div className="a-page">
      <div className="a-pagehead">
        <div>
          <h1 className="a-h1">{t("Portfolio")}</h1>
          <p className="a-sub">{t("The CAISSON coins in your wallet, what they are worth now, and dividends waiting for you.")}</p>
        </div>
      </div>
      {!address ? (
        <ConnectGate
          icon="wallet"
          title={t("Connect a wallet to see your coins")}
          points={[
            ["wallet", t("Your coins, valued live"), t("Balances are read from X Layer and priced from each coin's own pool.")],
            ["gift", t("Dividends in one place"), t("Dividend coins pay holders in the asset the coin is priced in. Claim each one here.")],
            ["clock", t("Your history"), t("Every buy, sell and claim you made on CAISSON.")],
          ]}
        />
      ) : !data ? (
        <><Sk h={86} r={20} /><Sk h={280} r={20} /></>
      ) : (
        <>
          <dl className="a-statline">
            <div><dt>{t("Value")}</dt><dd><CountUp value={data.totalUsd} format={usd} /></dd><small>{plural(t, data.positions.length, "{n} coin", "{n} coins")}</small></div>
            <div><dt>{t("Dividends to claim")}</dt><dd className="a-up"><CountUp value={data.dividendsUsd} format={usd} /></dd><small>{t("from dividend coins")}</small></div>
            <div><dt>{t("Trades")}</dt><dd>{data.trades.length}{data.trades.length === 100 ? "+" : ""}</dd><small>{t("on CAISSON")}</small></div>
          </dl>
          {data.positions.length === 0 ? (
            <Empty icon="wallet" title={t("No CAISSON coins in this wallet")}><Btn kind="dark" href="/app/explore" arrow>{t("Explore coins")}</Btn></Empty>
          ) : (
            <div className="a-tablewrap">
              <table className="a-table">
                <thead><tr><th>{t("Coin")}</th><th>{t("Balance")}</th><th>{t("Value")}</th><th>{t("24h")}</th><th>{t("Share of supply")}</th><th>{t("Dividends to claim")}</th><th /></tr></thead>
                <tbody>
                  {data.positions.map((p) => {
                    const owed = p.dividendOwed ? BigInt(p.dividendOwed) : 0n;
                    return (
                      <tr key={p.coin.address}>
                        <td><Link href={coinHref(p.coin.address)} className="a-cellcoin"><Avatar src={p.coin.image} size={38} /><span><CoinName c={p.coin} /><small className="a-row" style={{ gap: 4 }}><QuoteLogo symbol={p.coin.quoteSymbol} />${p.coin.symbol}</small></span></Link></td>
                        <td>{tokens(p.balance)}</td>
                        <td><b>{usd(p.valueUsd)}</b><div className="a-mute" style={{ fontSize: 11.5 }}>{quoteAmount(p.value, p.coin.quote)}</div></td>
                        <td><Change value={p.coin.change24h} /></td>
                        <td>{(units(p.balance, 18) / 1e7).toFixed(3)}%</td>
                        <td>{p.coin.dividend ? <>{quoteAmount(owed, p.coin.quote)}<div className="a-mute" style={{ fontSize: 11.5 }}>{usd(units(owed, quoteDecimals(p.coin.quote)) * quoteUsdOf(p.coin, data.okbUsd))}</div></> : <span className="a-mute">–</span>}</td>
                        <td>
                          <span className="a-row" style={{ justifyContent: "flex-end", gap: 6 }}>
                            {p.coin.dividend ? <ClaimBtn coin={p.coin} fn="claimDividends" amount={owed} label={t("Claim dividends")} kind="lime" /> : null}
                            <Btn kind="soft" size="s" href={coinHref(p.coin.address)}>{t("Trade")}</Btn>
                          </span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
          <Tabs kind="line" value={tab} onChange={setTab} label={t("History")} items={[{ value: "trades", label: t("Trades"), count: data.trades.length }, { value: "claims", label: t("Claims"), count: data.claims.length }]} />
          {tab === "trades" ? (
            data.trades.length === 0 ? <Empty icon="candles" title={t("No trades yet")} /> : (
              <div className="a-tablewrap">
                <table className="a-table" data-compact>
                  <thead><tr><th>{t("Time")}</th><th>{t("Coin")}</th><th>{t("Type")}</th><th>{t("Paid / received")}</th><th>{t("Coins")}</th><th>{t("Tx")}</th></tr></thead>
                  <tbody>
                    {data.trades.map((x: Trade) => {
                      const c = coinOf(x.coin);
                      return (
                        <tr key={x.id}>
                          <td className="a-mute">{now ? ago(x.timestamp, now) : ""}</td>
                          <td className="a-txt"><Link className="a-link" href={coinHref(x.coin)}>{c ? `$${c.symbol}` : `${x.coin.slice(0, 8)}…`}</Link></td>
                          <td className="a-txt"><b className={x.isBuy ? "a-up" : "a-down"}>{x.firstBuy ? t("First buy") : x.isBuy ? t("Buy") : t("Sell")}</b></td>
                          <td>{c ? quoteAmount(x.quoteAmount, c.quote) : "–"}</td>
                          <td>{tokens(x.tokenAmount)}</td>
                          <td><Addr a={x.txHash} tx /></td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )
          ) : data.claims.length === 0 ? <Empty icon="gift" title={t("Nothing claimed yet")} /> : (
            <div className="a-tablewrap">
              <table className="a-table" data-compact>
                <thead><tr><th>{t("Time")}</th><th>{t("Type")}</th><th>{t("Amount")}</th><th>{t("Tx")}</th></tr></thead>
                <tbody>
                  {data.claims.map((c: Claim) => (
                    <tr key={c.id}>
                      <td className="a-mute">{dateTime(c.timestamp)}</td>
                      <td className="a-txt">{c.kind === "DIVIDEND" ? t("Dividends") : c.kind === "CREATOR" ? t("Creator tax") : c.kind}</td>
                      <td>{quoteAmount(c.amount, c.quote)}</td>
                      <td><Addr a={c.txHash} tx /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}
    </div>
  );
}
