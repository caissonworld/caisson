import { NETWORK } from "@/lib/app/server";
import { forward, type Call } from "@/lib/app/upstream";

/**
 * JSON-RPC for the browser: reads only, through our server, so a paid RPC key never reaches the client.
 * Wallets send their own transactions; eth_sendRawTransaction is allowed only on the local fork (test wallets).
 */
const READS = new Set([
  "eth_chainId", "eth_blockNumber", "eth_call", "eth_getBalance", "eth_estimateGas", "eth_gasPrice", "eth_maxPriorityFeePerGas",
  "eth_feeHistory", "eth_getTransactionReceipt", "eth_getTransactionByHash", "eth_getTransactionCount", "eth_getBlockByNumber", "eth_getCode",
]);
// test wallets on the fork sign locally: they also need to send, and viem asks the node to fill a transaction first
const FORK_ONLY = new Set(["eth_sendRawTransaction", "eth_fillTransaction"]);
const allowed = (m: unknown) => typeof m === "string" && (READS.has(m) || (NETWORK === "fork" && FORK_ONLY.has(m)));

// A small per-address budget so this route cannot be used as somebody's free RPC (memory only, resets on restart).
const WINDOW_MS = 60_000;
const MAX_CALLS = 900;
const seen = new Map<string, { at: number; n: number }>();
function overBudget(ip: string, calls: number) {
  const now = Date.now();
  const e = seen.get(ip);
  if (!e || now - e.at > WINDOW_MS) {
    if (seen.size > 20_000) seen.clear();
    seen.set(ip, { at: now, n: calls });
    return false;
  }
  e.n += calls;
  return e.n > MAX_CALLS;
}

export async function POST(req: Request) {
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return Response.json({ error: "bad json" }, { status: 400 });
  }
  const calls = Array.isArray(body) ? body : [body];
  if (calls.length === 0 || calls.length > 40 || !calls.every((c) => c && typeof c === "object" && allowed((c as { method?: unknown }).method))) {
    return Response.json({ jsonrpc: "2.0", id: null, error: { code: -32601, message: "method not allowed" } }, { status: 403 });
  }
  const ip = (req.headers.get("x-forwarded-for") ?? "").split(",")[0]!.trim() || req.headers.get("x-real-ip") || "local";
  if (overBudget(ip, calls.length)) return Response.json({ jsonrpc: "2.0", id: null, error: { code: -32005, message: "too many requests" } }, { status: 429 });
  const answers = await forward(calls as Call[]);
  return Response.json(Array.isArray(body) ? answers : answers[0], { headers: { "cache-control": "no-store" } });
}
