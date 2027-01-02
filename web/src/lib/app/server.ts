// Server only: where the app's own contracts live and which RPC the server talks to.
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { Deployment, Hex } from "./chain";

/** CAISSON_NETWORK=fork (default: local anvil fork of X Layer) | xlayer (mainnet, once deployed). */
export const NETWORK: "fork" | "xlayer" = process.env.CAISSON_NETWORK === "xlayer" ? "xlayer" : "fork";
/** CAISSON_RPC_URL: one URL or several separated by commas, tried in that order (see upstream.ts). */
export const RPC_URLS = (process.env.CAISSON_RPC_URL || (NETWORK === "fork" ? "http://127.0.0.1:8546" : "https://rpc.xlayer.tech,https://xlayerrpc.okx.com,https://xlayer.drpc.org")).split(",").map((s) => s.trim()).filter(Boolean);

let cached: { at: number; d: Deployment | null } | null = null;

/** Addresses written by contracts/script/DeployCaisson.s.sol. Null until the contracts are deployed. */
export function getDeployment(): Deployment | null {
  if (cached && Date.now() - cached.at < 15_000) return cached.d;
  const file = process.env.CAISSON_DEPLOYMENT || join(process.cwd(), "..", "contracts", "deployments", NETWORK === "xlayer" ? "196.json" : "fork.json");
  let d: Deployment | null = null;
  try {
    // one known JSON file outside the app folder: tell the bundler not to trace the whole project for it
    if (existsSync(/*turbopackIgnore: true*/ file)) {
      const j = JSON.parse(readFileSync(/*turbopackIgnore: true*/ file, "utf8")) as Record<string, string>;
      const a = (k: string) => j[k] as Hex;
      if (j.launcher && j.hook && j.boost && j.usdc) d = { network: NETWORK, launcher: a("launcher"), hook: a("hook"), boost: a("boost"), usdc: a("usdc"), poolManager: a("poolManager"), affiliate: a("affiliate") ?? null };
    }
  } catch {
    d = null;
  }
  cached = { at: Date.now(), d };
  return d;
}
