// Which coin, if any, is CAISSON's own. The address is set when the site is built and nowhere else, so no launch form,
// profile edit or indexer row can make a coin look official:
//   NEXT_PUBLIC_OFFICIAL_COIN   contract address, only after the owner has confirmed it
//   NEXT_PUBLIC_OFFICIAL_NAME   its name for the footers, e.g. Caisson One ($ONE) (optional)
//   NEXT_PUBLIC_OFFICIAL_POST   link to the X post with the same address (optional)
//   NEXT_PUBLIC_OFFICIAL_SPOT_UNTIL   unix time (s) until which our coin has its own place in the Spotlight (optional)
import { getAddress, isAddress, type Hex } from "viem";
import { SOCIAL } from "@/lib/social";

const raw = (process.env.NEXT_PUBLIC_OFFICIAL_COIN ?? "").trim();
const post = (process.env.NEXT_PUBLIC_OFFICIAL_POST ?? "").trim();

/** Checksummed, or null while no address has been confirmed (or when the setting is not a valid address). */
export const OFFICIAL_COIN: Hex | null = isAddress(raw) ? getAddress(raw) : null;
export const OFFICIAL_NAME = (process.env.NEXT_PUBLIC_OFFICIAL_NAME ?? "").trim();
export const OFFICIAL_POST: string | null = /^https:\/\/(x|twitter)\.com\/caissonone\/status\/\d+/i.test(post) ? post : null;
/** Our own 24-hour place in the Spotlight. It is not a paid boost, takes none of the 3 paid slots and ends by itself. */
export const OFFICIAL_SPOT_SECONDS = 86_400;
export const OFFICIAL_SPOT_UNTIL = OFFICIAL_COIN && /^\d{10}$/.test(process.env.NEXT_PUBLIC_OFFICIAL_SPOT_UNTIL ?? "") ? Number(process.env.NEXT_PUBLIC_OFFICIAL_SPOT_UNTIL) : 0;
export const OFFICIAL_HANDLE = `@${SOCIAL.x.split("/").pop()}`;

export const isOfficial = (address: string) => !!OFFICIAL_COIN && address.toLowerCase() === OFFICIAL_COIN.toLowerCase();

type Named = { address: string; name: string; symbol: string; links?: Partial<Record<"website" | "x" | "telegram", string>> };

const flat = (s: string) => s.normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");

/** Does this coin carry our name, our links, or the official coin's own ticker or name? */
function looksLikeOurs(c: Named, official?: { name: string; symbol: string }): boolean {
  const name = flat(c.name), symbol = flat(c.symbol);
  if (name.includes("caisson") || symbol.includes("caisson")) return true;
  if (/^https?:\/\/([a-z0-9-]+\.)*caisson\.world([/?#]|$)/i.test(c.links?.website ?? "")) return true;
  if (/^https?:\/\/(www\.)?(x|twitter)\.com\/caissonone([/?#]|$)/i.test(c.links?.x ?? "")) return true;
  if (!official) return false;
  const own = [flat(official.name), flat(official.symbol)].filter(Boolean);
  return own.includes(name) || own.includes(symbol);
}

/**
 * official      the confirmed address
 * other         looks like ours, but another address is the confirmed one
 * unconfirmed   looks like ours while no address is confirmed yet (it may or may not be ours, so we do not say)
 */
export type Standing = "official" | "other" | "unconfirmed";

export function standingOf(c: Named, official?: { name: string; symbol: string }): Standing | null {
  if (isOfficial(c.address)) return "official";
  if (!looksLikeOurs(c, official)) return null;
  return OFFICIAL_COIN ? "other" : "unconfirmed";
}
