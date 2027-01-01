"use client";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { createPublicClient, createWalletClient, custom, defineChain, http, BaseError, ContractFunctionRevertedError, UserRejectedRequestError, type Hex, type PublicClient, type WalletClient } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import type { Deployment } from "@/lib/app/chain";
import { CHAIN_ID, XL } from "@/lib/app/chain";
import { netOf } from "@/lib/app/far";
import { refresh } from "@/lib/app/api";
import { trNow } from "@/lib/app/i18n";
import { toast } from "./toast";

/** X Layer, with reads going through our own /api/rpc. */
export const xlayer = defineChain({
  id: CHAIN_ID,
  name: "X Layer",
  nativeCurrency: { name: "OKB", symbol: "OKB", decimals: 18 },
  rpcUrls: { default: { http: ["/api/rpc"] } },
  blockExplorers: { default: { name: "OKLink", url: XL.explorer } },
});

type Eip1193 = { request: (a: { method: string; params?: unknown }) => Promise<unknown>; on?: (e: string, f: (...a: never[]) => void) => void; removeListener?: (e: string, f: (...a: never[]) => void) => void };
export type WalletOption = { id: string; name: string; icon: string | null; note?: string; provider?: Eip1193; devKey?: Hex };

type Ctx = {
  d: Deployment;
  pub: PublicClient;
  address: Hex | null;
  walletName: string | null;
  options: WalletOption[];
  connecting: string | null;
  modal: boolean;
  openModal: () => void;
  closeModal: () => void;
  connect: (o: WalletOption) => Promise<void>;
  disconnect: () => void;
  /** A signer for the connected wallet, already on X Layer. Opens the wallet list when nothing is connected. */
  signer: () => Promise<WalletClient | null>;
  /** Sends one transaction on another network (paying from there). Null when nothing is connected. */
  sendOn: (net: number, tx: { to: Hex; data: Hex; value: bigint }) => Promise<Hex | null>;
};
const WalletCtx = createContext<Ctx | null>(null);
export const useWallet = () => {
  const c = useContext(WalletCtx);
  if (!c) throw new Error("useWallet outside <WalletProvider>");
  return c;
};

type Net = { id: number; name: string; coin: string; rpc: string; explorer: string };
/** Puts the wallet on a network, and teaches it that network first when it does not know it. */
async function moveTo(provider: Eip1193, n: Net) {
  const hex = `0x${n.id.toString(16)}`;
  const now = (await provider.request({ method: "eth_chainId" })) as string;
  if (now?.toLowerCase() === hex) return;
  try {
    await provider.request({ method: "wallet_switchEthereumChain", params: [{ chainId: hex }] });
  } catch (e) {
    const err = e as { code?: number; data?: { originalError?: { code?: number } } };
    if (err.code !== 4902 && err.data?.originalError?.code !== 4902) throw e;
    await provider.request({
      method: "wallet_addEthereumChain",
      params: [{ chainId: hex, chainName: n.name, nativeCurrency: { name: n.coin, symbol: n.coin, decimals: 18 }, rpcUrls: [n.rpc], blockExplorerUrls: [n.explorer] }],
    });
  }
}

const LAST = "caisson.wallet";
const KNOWN_ICONS: Record<string, string> = {
  "io.rabby": "/assets/logos/rabby.svg",
  "com.okex.wallet": "/assets/logos/okx-wallet.svg",
  "io.metamask": "/assets/logos/metamask.svg",
};

export function WalletProvider({ d, children }: { d: Deployment; children: ReactNode }) {
  const pub = useMemo(() => createPublicClient({ chain: xlayer, transport: http("/api/rpc", { batch: { wait: 12 } }) }) as PublicClient, []);
  const [options, setOptions] = useState<WalletOption[]>([]);
  const [address, setAddress] = useState<Hex | null>(null);
  const [walletName, setWalletName] = useState<string | null>(null);
  const [connecting, setConnecting] = useState<string | null>(null);
  const [modal, setModal] = useState(false);
  const active = useRef<WalletOption | null>(null);
  const client = useRef<WalletClient | null>(null);

  // Discover wallets. On the local fork only the test wallets are offered: a real wallet would send the same
  // transaction to real X Layer, where these fork addresses hold no contracts.
  useEffect(() => {
    if (d.network === "fork") {
      let on = true;
      void import("@/lib/app/devwallet").then((m) => {
        if (!on) return;
        const list = m.DEV_WALLETS.map((w) => ({ id: w.id, name: w.name, icon: null, note: w.note, devKey: w.key }));
        setOptions(list);
        const last = list.find((w) => w.id === localStorage.getItem(LAST));
        if (last) void connectTo(last, true);
      });
      return () => { on = false; };
    }
    const found = new Map<string, WalletOption>();
    const push = () => setOptions([...found.values()]);
    const onAnnounce = (e: Event) => {
      const det = (e as CustomEvent<{ info: { rdns: string; name: string; icon: string }; provider: Eip1193 }>).detail;
      if (!det?.info?.rdns || found.has(det.info.rdns)) return;
      const icon = KNOWN_ICONS[det.info.rdns] ?? (/^data:image\/(png|svg\+xml|webp|jpeg);/.test(det.info.icon) ? det.info.icon : null);
      found.set(det.info.rdns, { id: det.info.rdns, name: det.info.name, icon, provider: det.provider });
      push();
      if (det.info.rdns === localStorage.getItem(LAST) && !active.current) void connectTo(found.get(det.info.rdns)!, true);
    };
    window.addEventListener("eip6963:announceProvider", onAnnounce);
    window.dispatchEvent(new Event("eip6963:requestProvider"));
    const legacy = setTimeout(() => {
      const eth = (window as unknown as { ethereum?: Eip1193 }).ethereum;
      if (found.size === 0 && eth) {
        found.set("injected", { id: "injected", name: "Browser wallet", icon: null, provider: eth });
        push();
      }
    }, 400);
    return () => {
      window.removeEventListener("eip6963:announceProvider", onAnnounce);
      clearTimeout(legacy);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [d.network]);

  const drop = useCallback(() => {
    active.current = null;
    client.current = null;
    setAddress(null);
    setWalletName(null);
  }, []);

  const connectTo = useCallback(async (o: WalletOption, silent = false) => {
    setConnecting(o.id);
    try {
      if (o.devKey) {
        const account = privateKeyToAccount(o.devKey);
        client.current = createWalletClient({ account, chain: xlayer, transport: http("/api/rpc") });
        setAddress(account.address);
      } else if (o.provider) {
        const accounts = (await o.provider.request({ method: silent ? "eth_accounts" : "eth_requestAccounts" })) as Hex[];
        if (!accounts?.[0]) {
          if (!silent) throw new Error("The wallet returned no account");
          return;
        }
        client.current = createWalletClient({ account: accounts[0], chain: xlayer, transport: custom(o.provider) });
        setAddress(accounts[0]);
        o.provider.on?.("accountsChanged", ((accs: Hex[]) => {
          if (active.current !== o) return;
          if (!accs?.[0]) return drop();
          client.current = createWalletClient({ account: accs[0], chain: xlayer, transport: custom(o.provider!) });
          setAddress(accs[0]);
        }) as never);
      }
      active.current = o;
      setWalletName(o.name);
      localStorage.setItem(LAST, o.id);
      setModal(false);
    } catch (e) {
      if (!silent) toast({ kind: "fail", title: trNow("Could not connect"), text: errorText(e) });
    } finally {
      setConnecting(null);
    }
  }, [drop]);

  const disconnect = useCallback(() => {
    localStorage.removeItem(LAST);
    drop();
  }, [drop]);

  const signer = useCallback(async () => {
    const c = client.current;
    const o = active.current;
    if (!c || !o) {
      setModal(true);
      return null;
    }
    if (o.provider) await moveTo(o.provider, { id: CHAIN_ID, name: "X Layer", coin: "OKB", rpc: "https://rpc.xlayer.tech", explorer: XL.explorer });
    return c;
  }, []);

  const sendOn = useCallback(async (net: number, tx: { to: Hex; data: Hex; value: bigint }) => {
    const o = active.current, account = client.current?.account;
    if (!o || !account) {
      setModal(true);
      return null;
    }
    if (!o.provider) throw new Error("Test wallets live on the local X Layer only");
    const n = netOf(net);
    await moveTo(o.provider, n);
    // viem asks the wallet for its network once more before sending, and refuses when it is not this one
    const chain = defineChain({ id: n.id, name: n.name, nativeCurrency: { name: n.coin, symbol: n.coin, decimals: 18 }, rpcUrls: { default: { http: [n.rpc] } } });
    return createWalletClient({ account, chain, transport: custom(o.provider) }).sendTransaction({ account, chain, ...tx });
  }, []);

  const value = useMemo<Ctx>(
    () => ({ d, pub, address, walletName, options, connecting, modal, openModal: () => setModal(true), closeModal: () => setModal(false), connect: (o) => connectTo(o), disconnect, signer, sendOn }),
    [d, pub, address, walletName, options, connecting, modal, connectTo, disconnect, signer, sendOn],
  );
  return <WalletCtx.Provider value={value}>{children}</WalletCtx.Provider>;
}

/** A short, human reason out of a wallet or contract error. */
export function errorText(e: unknown): string {
  if (e instanceof BaseError) {
    if (e.walk((x) => x instanceof UserRejectedRequestError)) return trNow("Cancelled in the wallet");
    const rev = e.walk((x) => x instanceof ContractFunctionRevertedError) as ContractFunctionRevertedError | null;
    const name = rev?.data?.errorName;
    if (name) return REVERTS[name] ? trNow(REVERTS[name]) : name;
    return e.shortMessage.replace(/\.$/, "");
  }
  const m = (e as { message?: string })?.message ?? String(e);
  if (/user rejected|denied|4001/i.test(m)) return trNow("Cancelled in the wallet");
  return m.split("\n")[0]!.slice(0, 140);
}
const REVERTS: Record<string, string> = {
  SnipeLimit: "Anti-sniper rule: at most 1% of the supply per transaction in the first 2 minutes",
  FirstBuyTooLarge: "The first buy is above the cap for this market cap",
  Paused: "New launches are paused right now",
  OnlyCreator: "Only the coin's creator can do this",
  BadValue: "The amount sent does not match",
  V4TooLittleReceived: "The price moved past your slippage limit",
};

export type TxStep = "idle" | "wallet" | "pending" | "ok" | "fail";

/**
 * Runs one transaction with live feedback: a toast that walks wallet → pending → confirmed, and a `step` the
 * calling button can show. Resolves to the receipt, or null when it was cancelled or failed.
 */
export function useTx() {
  const { pub, signer } = useWallet();
  const [step, setStep] = useState<TxStep>("idle");
  const alive = useRef(true);
  useEffect(() => () => { alive.current = false; }, []);
  const set = (s: TxStep) => { if (alive.current) setStep(s); };

  const run = useCallback(
    async (title: string, send: (c: WalletClient) => Promise<Hex>, okText?: string) => {
      let c: WalletClient | null;
      try {
        c = await signer();
      } catch (e) {
        toast({ kind: "fail", title: trNow("Wrong network"), text: errorText(e) });
        return null;
      }
      if (!c) return null;
      set("wallet");
      const id = toast({ kind: "wallet", title, text: trNow("Confirm in your wallet") });
      try {
        const hash = await send(c);
        set("pending");
        toast({ id, kind: "pending", title, text: trNow("Waiting for X Layer"), hash });
        const receipt = await pub.waitForTransactionReceipt({ hash, pollingInterval: 700 });
        if (receipt.status !== "success") throw new Error("The transaction was reverted");
        set("ok");
        toast({ id, kind: "ok", title, text: okText ?? trNow("Confirmed"), hash });
        // the indexer needs a moment to see the block
        setTimeout(() => refresh("/"), 900);
        setTimeout(() => refresh("/"), 3200);
        setTimeout(() => set("idle"), 1800);
        return receipt;
      } catch (e) {
        set("fail");
        toast({ id, kind: "fail", title, text: errorText(e) });
        setTimeout(() => set("idle"), 1600);
        return null;
      }
    },
    [pub, signer],
  );
  return { step, busy: step === "wallet" || step === "pending", run };
}
