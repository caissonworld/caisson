"use client";
// Affiliates: the link a visitor came through, the "share and earn" card on a coin page, and the creator's switch.
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import type { Hex } from "viem";
import { affiliateCut, creatorPart, earnerOf, keepRef, refLink, SHARES } from "@/lib/app/affiliate";
import { refresh } from "@/lib/app/api";
import { affiliateAbi, erc20Abi, launcherAbi, NATIVE } from "@/lib/app/chain";
import { bps, cents, quoteAmount, short } from "@/lib/app/format";
import { useT } from "@/lib/app/i18n";
import type { Coin } from "@/lib/app/types";
import { Ic } from "./icons";
import { toast } from "./toast";
import { Btn, Modal, Sk, Tip } from "./ui";
import { useTx, useWallet, xlayer } from "./wallet";

const same = (a?: string | null, b?: string | null) => !!a && !!b && a.toLowerCase() === b.toLowerCase();
/** The offer is on, and there is a creator tax to share. */
export const sharing = (c: Coin) => c.affiliateBps > 0 && creatorPart(c) > 0;

/** Who earns when the connected wallet trades this coin. `check` reads it again from the chain just before a trade. */
export function useEarner(c: Coin) {
  const { pub, address, d } = useWallet();
  const on = !!d.affiliate && c.affiliateBps > 0;
  const [link, setLink] = useState<string | null>(null);
  const [tied, setTied] = useState<string | null>(null);
  useEffect(() => setLink(keepRef(c.address, window.location.search)), [c.address]);
  const read = useCallback(async () => {
    if (!on || !address) return null;
    const a = await pub.readContract({ abi: affiliateAbi, address: d.affiliate!, functionName: "broughtBy", args: [c.address, address] });
    return a === NATIVE ? null : a;
  }, [on, address, pub, d.affiliate, c.address]);
  useEffect(() => {
    let live = true;
    setTied(null);
    read().then((a) => { if (live) setTied(a); }, () => undefined);
    return () => { live = false; };
  }, [read]);
  const pick = (isBuy: boolean, t: string | null) => (address ? earnerOf({ open: on, owner: c.creator, trader: address, tied: t, link, isBuy }) : null);
  return {
    earner: (isBuy: boolean) => pick(isBuy, tied),
    check: async (isBuy: boolean) => {
      const t = await read().catch(() => tied);
      setTied(t);
      return pick(isBuy, t);
    },
  };
}

/**
 * Lets the affiliate contract take the input of one trade. Money is approved to the exact amount; for the coin itself
 * the wallet's whole balance, so selling in parts asks once.
 */
export async function allowShared(w: ReturnType<typeof useWallet>, tx: ReturnType<typeof useTx>, token: Hex, title: string, amount: bigint, upTo: bigint): Promise<boolean> {
  const spender = w.d.affiliate!;
  const has = await w.pub.readContract({ abi: erc20Abi, address: token, functionName: "allowance", args: [w.address!, spender] });
  if (has >= amount) return true;
  return !!(await tx.run(title, (cl) => cl.writeContract({ account: cl.account!, chain: xlayer, abi: erc20Abi, address: token, functionName: "approve", args: [spender, upTo > amount ? upTo : amount] })));
}

/** One line in the trade panel: whose link this trade pays. */
export function EarnerLine({ a }: { a: string }) {
  const t = useT();
  return <div><dt>{t("Brought by")}<Tip text={t("You came through this wallet's link. It earns a part of the creator's tax when you trade. You pay nothing extra.")} /></dt><dd>{short(a.toLowerCase(), 6, 4)}</dd></div>;
}

export function CopyLink({ coin, kind = "dark", size, block }: { coin: Coin; kind?: "dark" | "soft"; size?: "s"; block?: boolean }) {
  const t = useT();
  const { address, openModal } = useWallet();
  const [done, setDone] = useState(false);
  useEffect(() => {
    if (!done) return;
    const id = setTimeout(() => setDone(false), 1600);
    return () => clearTimeout(id);
  }, [done]);
  const copy = async () => {
    if (!address) return openModal();
    const url = refLink(window.location.origin, coin.address, address);
    try {
      await navigator.clipboard.writeText(url);
      setDone(true);
    } catch {
      toast({ kind: "ok", title: t("Your link"), text: url }); // the browser refused the clipboard: show it instead
    }
  };
  return <Btn kind={kind} size={size} block={block} icon={address ? (done ? "check" : "copy") : "wallet"} onClick={() => void copy()}>{address ? (done ? t("Copied") : t("Copy my link")) : t("Connect to get a link")}</Btn>;
}

/** Coin page: anyone can bring traders and earn. Hidden when the creator shares nothing. */
export function ShareEarn({ c }: { c: Coin }) {
  const t = useT();
  const { address, d } = useWallet();
  if (!d.affiliate || !sharing(c)) return null;
  const mine = same(address, c.creator);
  return (
    <div className="a-panel a-earn">
      <div className="a-panel-body" style={{ display: "grid", gap: 12, paddingTop: 16 }}>
        <div className="a-earn-top">
          <div>
            <b>{mine ? t("Affiliate is open") : t("Share this coin and earn")}</b>
            <p className="a-hint">{mine ? t("People who bring traders get {p} of your part of the tax.", { p: bps(c.affiliateBps) }) : t("You get {p} of the creator's tax whenever someone trades through your link. They pay nothing extra.", { p: bps(c.affiliateBps) })}</p>
          </div>
          <span className="a-earn-num"><b>{cents(affiliateCut(c, c.affiliateBps, 100))}</b><small>{t("per $100 traded")}</small></span>
        </div>
        <div className="a-row" style={{ gap: 8, flexWrap: "wrap" }}>
          {mine ? <Btn kind="dark" size="s" href={`/app/creators?coin=${c.address}`}>{t("Change or close")}</Btn> : <CopyLink coin={c} size="s" />}
          <Btn kind="soft" size="s" href="/app/affiliate">{mine ? t("How it works") : t("My earnings")}</Btn>
        </div>
      </div>
    </div>
  );
}

/** The creator's control for one coin: open (two confirmations) or change the share. */
function Offer({ coin: c, onClose }: { coin: Coin; onClose: () => void }) {
  const t = useT();
  const { pub, d, address } = useWallet();
  const tx = useTx();
  const on = c.affiliateBps > 0;
  const [share, setShare] = useState<number>(c.affiliateBps || 2000);
  /** The share is saved on chain by this wallet, and only the second confirmation is missing. */
  const [saved, setSaved] = useState<number | null>(null);
  const [step, setStep] = useState<"" | "share" | "on">("");
  const offer = useCallback(() => pub.readContract({ abi: affiliateAbi, address: d.affiliate!, functionName: "offers", args: [c.address] }), [pub, d.affiliate, c.address]);
  useEffect(() => {
    if (on) return;
    let live = true;
    offer().then(([owner, set]) => { if (live && same(owner, address) && set > 0) { setSaved(set); setShare(set); } }, () => undefined);
    return () => { live = false; };
  }, [on, offer, address]);

  const write = (title: string, functionName: "open" | "setShare", ok?: string) =>
    tx.run(title, async (cl) => {
      const call = { account: cl.account!, abi: affiliateAbi, address: d.affiliate!, functionName, args: [c.address, share] } as never;
      await pub.simulateContract(call);
      return cl.writeContract({ ...(call as object), chain: xlayer } as never);
    }, ok);

  async function switchOn() {
    try {
      if (saved !== share) {
        setStep("share");
        if (!(await write(t("Set the affiliate share"), "open"))) return;
        setSaved(share);
      }
      // never hand the role over unless the contract already knows who to give it back to
      const [owner, set] = await offer();
      if (!same(owner, address) || set !== share) return toast({ kind: "fail", title: t("Open affiliate"), text: t("The share is not confirmed yet. Try again in a few seconds.") });
      setStep("on");
      const r = await tx.run(t("Open affiliate"), (cl) => cl.writeContract({ account: cl.account!, chain: xlayer, abi: launcherAbi, address: d.launcher, functionName: "setCreator", args: [c.address, d.affiliate!] }), t("Affiliate is open"));
      if (r) { refresh("/creator"); onClose(); }
    } catch {
      toast({ kind: "fail", title: t("Open affiliate"), text: t("X Layer did not answer. Try again.") });
    } finally {
      setStep("");
    }
  }
  async function change() {
    setStep("share");
    if (await write(t("Change the share"), "setShare", t("For trades from now on"))) onClose();
    setStep("");
  }

  const part = creatorPart(c);
  if (part === 0) return <p className="a-sub">{t("This coin gives all of its tax to holders and the buyback. There is no creator part to share.")}</p>;
  const cut = affiliateCut(c, share, 100);
  return (
    <div style={{ display: "grid", gap: 16 }}>
      <p className="a-sub">{t("Anyone can share a link to your coin. When someone trades through it, a part of your tax goes to the person who shared it.")}</p>
      <div className="a-field">
        <span className="a-label">{t("Their share of your tax")}</span>
        <div className="a-shares" role="group" aria-label={t("Their share of your tax")}>
          {SHARES.map((s) => <button key={s} type="button" aria-pressed={share === s} disabled={tx.busy} onClick={() => setShare(s)}>{s / 100}%</button>)}
        </div>
      </div>
      <dl className="a-lines a-soft" style={{ padding: "14px 16px" }}>
        <div><dt>{t("On every $100 traded through a link")}</dt><dd /></div>
        <div><dt>{t("The affiliate gets")}</dt><dd>{cents(cut)}</dd></div>
        <div><dt>{t("You keep")}</dt><dd>{cents(part * 100 - cut)}</dd></div>
        {on ? <div><dt>{t("Paid to affiliates so far")}</dt><dd>{quoteAmount(c.affiliateEarned, c.quote)}</dd></div> : null}
      </dl>
      <ul className="a-ticks">
        <li><Ic n="check" />{t("Only trades made on CAISSON through a link count. All other trades pay you in full.")}</li>
        <li><Ic n="check" />{t("Change the share or close it whenever you like. What people earned before stays theirs.")}</li>
        <li><Ic n="check" />{t("While it is open, the affiliate contract holds the creator role of this coin for you. It comes back to you when you close it.")}</li>
      </ul>
      {on ? (
        <Btn kind="dark" size="l" block step={step === "share" ? tx.step : "idle"} disabled={tx.busy || share === c.affiliateBps} onClick={() => void change()}>{t("Save the share")}</Btn>
      ) : (
        <div style={{ display: "grid", gap: 8 }}>
          <Btn kind="primary" size="l" block step={tx.step} busy={step !== "" && !tx.busy} onClick={() => void switchOn()}>{saved === share ? t("Finish opening") : t("Open at {p}", { p: `${share / 100}%` })}</Btn>
          <p className="a-hint" style={{ textAlign: "center" }}>{saved === share ? t("The share is saved. One confirmation left.") : t("Two confirmations in your wallet. You pay only gas.")}</p>
        </div>
      )}
    </div>
  );
}

export function OfferModal({ coin, onClose }: { coin: Coin | null; onClose: () => void }) {
  const t = useT();
  return <Modal open={!!coin} onClose={onClose} title={coin ? t("Affiliate for {s}", { s: `$${coin.symbol}` }) : ""} width={480}>{coin ? <Offer coin={coin} onClose={onClose} /> : <Sk h={200} />}</Modal>;
}

/** Ends the offer for one coin: one confirmation, and the contract hands the creator role back. */
export function CloseAffiliate({ c }: { c: Coin }) {
  const t = useT();
  const { pub, d } = useWallet();
  const tx = useTx();
  const off = async () => {
    const r = await tx.run(t("Close affiliate"), async (cl) => {
      const call = { account: cl.account!, abi: affiliateAbi, address: d.affiliate!, functionName: "close", args: [c.address] } as const;
      await pub.simulateContract(call);
      return cl.writeContract({ ...call, chain: xlayer });
    }, t("Your part of the tax was paid to you"));
    if (r) [0, 1500, 3500].forEach((ms) => setTimeout(() => refresh("/creator"), ms));
  };
  return <Btn kind="soft" step={tx.step} disabled={tx.busy} onClick={() => void off()}>{t("Close affiliate")}</Btn>;
}
