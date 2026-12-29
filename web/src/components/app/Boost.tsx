"use client";
import { useState } from "react";
import { useApi, useNow } from "@/lib/app/api";
import { boostAbi } from "@/lib/app/chain";
import { clock, units, usd } from "@/lib/app/format";
import { useT } from "@/lib/app/i18n";
import type { Boosts, Coin, Stats } from "@/lib/app/types";
import { Ic } from "./icons";
import { SpotPoster } from "./Spotlight";
import { Btn, Modal, Sk } from "./ui";
import { useTx, useWallet, xlayer } from "./wallet";

export const planLabel = (seconds: number) => (seconds % 86400 === 0 ? `${seconds / 86400 * 24} h` : `${Math.round(seconds / 3600)} h`);

/** Plan picker + pay button for one coin. The payment goes straight to the CAISSON treasury on chain. */
export function BoostBuy({ coin, onDone }: { coin: Coin; onDone?: () => void }) {
  const t = useT();
  const now = useNow(1);
  const { d, pub, address, openModal } = useWallet();
  const tx = useTx();
  const { data } = useApi<Boosts>("/boosts", 10000);
  const { data: stats } = useApi<Stats>("/stats", 15000);
  const [plan, setPlan] = useState(1);
  if (!data) return <Sk h={220} r={16} />;
  const plans = data.plans.filter((p) => p.price !== "0");
  const chosen = plans.find((p) => p.id === plan) ?? plans[0];
  const wait = data.next ? Number(data.next.start) - now : 0;
  const pay = async () => {
    if (!address) return openModal();
    if (!chosen) return;
    const r = await tx.run(
      t("Boost {s}", { s: `$${coin.symbol}` }),
      async (cl) => {
        // the price is read from the contract at the last moment: the owner may have changed it
        const [, price] = await pub.readContract({ abi: boostAbi, address: d.boost, functionName: "plans", args: [chosen.id] });
        return cl.writeContract({ account: cl.account!, chain: xlayer, abi: boostAbi, address: d.boost, functionName: "boost", args: [coin.address, chosen.id], value: price });
      },
      wait > 5 ? t("Queued for the next free slot") : t("In the spotlight"),
    );
    if (r) onDone?.();
  };
  return (
    <div style={{ display: "grid", gap: 14 }}>
      <div style={{ display: "grid", gap: 8 }}>
        <span className="a-hint">{t("This is how it will look at the top of the Board")}</span>
        <SpotPoster c={coin} left={chosen?.duration ?? 3600} total={chosen?.duration ?? 3600} preview />
      </div>
      <div className="a-opts" style={{ "--n": plans.length } as React.CSSProperties}>
        {plans.map((p) => {
          const okb = units(p.price, 18);
          return (
            <button key={p.id} type="button" className="a-opt" aria-pressed={p.id === chosen?.id} onClick={() => setPlan(p.id)}>
              <b>{planLabel(p.duration)}</b>
              <span className="a-mono" style={{ fontSize: 15, color: "var(--a-ink)" }}>{okb} OKB</span>
              <span>{stats ? usd(okb * stats.okbUsd) : " "}</span>
            </button>
          );
        })}
      </div>
      <p className="a-hint">
        <Ic n="clock" />{" "}
        {wait > 5 ? t("All 3 spotlight slots are busy. Yours starts in {x}.", { x: clock(wait) }) : t("A slot is free: your boost starts right away.")}{" "}
        {t("A boost only changes where the coin is shown on CAISSON. It does nothing to the price, and it cannot be refunded.")}
      </p>
      <Btn kind="primary" size="l" block icon="bolt" step={tx.step} onClick={() => void pay()}>
        {address ? t("Boost for {p} OKB", { p: chosen ? units(chosen.price, 18) : "" }) : t("Connect wallet")}
      </Btn>
    </div>
  );
}

export function BoostModal({ open, onClose, coin }: { open: boolean; onClose: () => void; coin: Coin }) {
  const t = useT();
  return (
    <Modal open={open} onClose={onClose} title={t("Boost")} width={540}>
      {open ? <BoostBuy coin={coin} onDone={onClose} /> : null}
    </Modal>
  );
}
