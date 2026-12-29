// Mirror of ../../../../shared/profile.ts (the metadata server rebuilds this exact text and checks the signature
// against the coin's creator on chain). Keep the two files identical in behaviour: if the text differs by one
// character the server answers 403. Verified end to end on the fork (creator edit accepted).

export type ProfileLinks = { website?: string; x?: string; telegram?: string };
export type Profile = { links: ProfileLinks; description: string; timestamp: number };

export function profileMessage(coin: string, p: Profile): string {
  return [
    "CAISSON coin profile update",
    `Coin: ${coin.toLowerCase()}`,
    `Website: ${p.links.website ?? ""}`,
    `X: ${p.links.x ?? ""}`,
    `Telegram: ${p.links.telegram ?? ""}`,
    `Description: ${p.description}`,
    `Time: ${p.timestamp}`,
  ].join("\n");
}

const httpsUrl = (v: string) => {
  try {
    const u = new URL(v);
    return u.protocol === "https:" && u.hostname.includes(".") ? u.toString() : null;
  } catch {
    return null;
  }
};

/** Cleans links to the same canonical form the server uses, or returns an error text. */
export function cleanLinks(raw: Record<string, string>): ProfileLinks | string {
  const out: ProfileLinks = {};
  const str = (k: string) => (typeof raw[k] === "string" ? raw[k]!.trim() : "");
  let web = str("website");
  if (web) {
    if (!/^https?:\/\//i.test(web)) web = `https://${web}`;
    const u = httpsUrl(web);
    if (!u || u.length > 200) return "website must be an https link";
    out.website = u;
  }
  const x = str("x").replace(/^@/, "");
  if (x) {
    const m = x.match(/^(?:https:\/\/(?:x|twitter)\.com\/)?([A-Za-z0-9_]{1,15})\/?$/);
    if (!m) return "x must be a handle or an x.com link";
    out.x = `https://x.com/${m[1]}`;
  }
  const tg = str("telegram").replace(/^@/, "");
  if (tg) {
    const m = tg.match(/^(?:https:\/\/t\.me\/)?([A-Za-z0-9_+]{3,64})\/?$/);
    if (!m) return "telegram must be a handle or a t.me link";
    out.telegram = `https://t.me/${m[1]}`;
  }
  return out;
}

export function cleanText(v: string): string {
  // eslint-disable-next-line no-control-regex
  return v.replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, "").replace(/\s+/g, " ").trim();
}
