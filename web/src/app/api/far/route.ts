import { createPublicClient, encodeFunctionData, http, parseAbi, parseUnits, toHex, type Hex, type PublicClient } from "viem";
import { erc20Abi } from "@/lib/app/chain";
import { NETWORK, RPC_URLS } from "@/lib/app/server";
import { FAR_ASSETS, FAR_NETS, isCoin, LIFI_DIAMOND } from "@/lib/app/far";

/**
 * What a wallet holds on the other networks, read through our server so the page asks one address instead of four.
 *   GET /api/far?wallet=0x…            { "8453-ETH": { bal: "123" }, "8453-USDC": { bal: "5000000", ok: "0" }, … }
 *   GET /api/far?net=8453&tx=0x…       { state: "wait" | "ok" | "failed" }   did the payment get into a block?
 *   GET /api/far?net=8453&code=0x…     { kind: "key" | "contract" }   a contract wallet may not exist on X Layer
 *   POST /api/far                      local test network only: plays the bridge for the test wallets
 * `ok` is how much LI.FI's contract may already take of a token. A network that does not answer is left out: the page
 * then says it does not know, instead of showing a zero. CAISSON_FAR_RPC_<net> replaces a public node.
 */
const NODES: Record<number, string> = {
  1: "https://ethereum-rpc.publicnode.com",
  56: "https://bsc-rpc.publicnode.com",
  8453: "https://base-rpc.publicnode.com",
  42161: "https://arbitrum-one-rpc.publicnode.com",
};
const MULTICALL = "0xcA11bde05977b3631167028862bE2a173976CA11" as Hex;
const multi = parseAbi([
  "struct Call { address target; bool allowFailure; bytes callData; }",
  "struct Result { bool success; bytes returnData; }",
  "function aggregate3(Call[] calls) payable returns (Result[] returnData)",
  "function getEthBalance(address addr) view returns (uint256 balance)",
]);
const nodes = new Map<number, PublicClient>(
  FAR_NETS.map((n) => [n.id, createPublicClient({ transport: http(process.env[`CAISSON_FAR_RPC_${n.id}`] || NODES[n.id], { timeout: 7_000, retryCount: 1 }) })]),
);

type Holding = { bal: string; ok?: string };
async function holdings(net: number, wallet: Hex): Promise<Record<string, Holding>> {
  const list = FAR_ASSETS.filter((a) => a.net === net);
  const calls = list.flatMap((a) =>
    isCoin(a)
      ? [{ target: MULTICALL, callData: encodeFunctionData({ abi: multi, functionName: "getEthBalance", args: [wallet] }) }]
      : [
          { target: a.address, callData: encodeFunctionData({ abi: erc20Abi, functionName: "balanceOf", args: [wallet] }) },
          { target: a.address, callData: encodeFunctionData({ abi: erc20Abi, functionName: "allowance", args: [wallet, LIFI_DIAMOND] }) },
        ],
  );
  const { result } = await nodes.get(net)!.simulateContract({ address: MULTICALL, abi: multi, functionName: "aggregate3", args: [calls.map((c) => ({ ...c, allowFailure: true }))] });
  const out: Record<string, Holding> = {};
  let i = 0;
  const next = () => { const r = result[i++]!; return r.success && r.returnData.length === 66 ? BigInt(r.returnData).toString() : null; };
  for (const a of list) {
    const bal = next(), ok = isCoin(a) ? undefined : next();
    if (bal !== null && ok !== null) out[a.id] = ok === undefined ? { bal } : { bal, ok };
  }
  return out;
}

// memory only: one answer per wallet for a few seconds, and a small budget for each visitor
const recent = new Map<string, { at: number; body: Promise<Record<string, Holding>> }>();
const visits = new Map<string, { at: number; n: number }>();
function tooMany(req: Request) {
  const ip = (req.headers.get("x-forwarded-for") ?? "").split(",")[0]!.trim() || req.headers.get("x-real-ip") || "local";
  const now = Date.now(), v = visits.get(ip);
  if (v && now - v.at < 60_000) return ++v.n > 60;
  if (visits.size > 20_000) visits.clear();
  visits.set(ip, { at: now, n: 1 });
  return false;
}
const send = (body: unknown, status = 200) => Response.json(body, { status, headers: { "cache-control": "no-store" } });

export async function GET(req: Request) {
  const q = new URL(req.url).searchParams;
  if (tooMany(req)) return send({ error: "too many requests" }, 429);

  const tx = q.get("tx"), net = Number(q.get("net"));
  if (tx !== null) {
    if (!/^0x[0-9a-fA-F]{64}$/.test(tx) || !nodes.has(net)) return send({ error: "bad request" }, 400);
    try {
      const r = await nodes.get(net)!.getTransactionReceipt({ hash: tx as Hex });
      return send({ state: r.status === "success" ? "ok" : "failed" });
    } catch {
      return send({ state: "wait" });
    }
  }

  const who = q.get("code");
  if (who !== null) {
    if (!/^0x[0-9a-fA-F]{40}$/.test(who) || !nodes.has(net)) return send({ error: "bad request" }, 400);
    try {
      const code = await nodes.get(net)!.getCode({ address: who as Hex });
      // 0xef0100…: an ordinary key that borrowed some code (EIP-7702). The same key still owns the address everywhere.
      return send({ kind: !code || code === "0x" || code.toLowerCase().startsWith("0xef0100") ? "key" : "contract" });
    } catch {
      return send({ error: "no answer" }, 502);
    }
  }

  const wallet = q.get("wallet") ?? "";
  if (!/^0x[0-9a-fA-F]{40}$/.test(wallet)) return send({ error: "bad request" }, 400);
  if (NETWORK === "fork") return send(Object.fromEntries(FAR_ASSETS.map((a) => [a.id, { bal: parseUnits(isCoin(a) ? "0.5" : "500", a.decimals).toString(), ok: "0" }])));
  const key = wallet.toLowerCase();
  let hit = recent.get(key);
  if (!hit || Date.now() - hit.at > 6_000) {
    if (recent.size > 5_000) recent.clear();
    const body = Promise.all(FAR_NETS.map((n) => holdings(n.id, wallet as Hex).catch(() => ({}) as Record<string, Holding>))).then((l) => Object.assign({}, ...l) as Record<string, Holding>);
    recent.set(key, (hit = { at: Date.now(), body }));
  }
  return send(await hit.body);
}

/** Practice: a few seconds after a test wallet "sends", the OKB shows up on the local test network. Refused anywhere else. */
export async function POST(req: Request) {
  const rpc = RPC_URLS[0] ?? "";
  if (NETWORK !== "fork" || !/^http:\/\/(127\.0\.0\.1|localhost):/.test(rpc)) return send({ error: "not here" }, 404);
  const { wallet, okb } = (await req.json().catch(() => ({}))) as { wallet?: string; okb?: string };
  if (!/^0x[0-9a-fA-F]{40}$/.test(wallet ?? "") || !/^\d{1,21}$/.test(okb ?? "")) return send({ error: "bad request" }, 400);
  const node = createPublicClient({ transport: http(rpc) });
  setTimeout(async () => {
    try {
      const bal = await node.getBalance({ address: wallet as Hex });
      await node.request({ method: "anvil_setBalance", params: [wallet, toHex(bal + BigInt(okb!))] } as never);
    } catch {
      /* the test network was stopped */
    }
  }, 12_000);
  return send({ hash: toHex(crypto.getRandomValues(new Uint8Array(32))) });
}
