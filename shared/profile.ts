/**
 * Coin profile that the creator may change after launch (links and description only; the name, ticker, image and
 * terms are fixed on chain). The web asks the creator's wallet to sign `profileMessage(...)`; the server rebuilds
 * the same text and checks the signature against the coin's creator on chain.
 */

export type ProfileLinks = { website?: string; x?: string; telegram?: string };
export type Profile = { links: ProfileLinks; description: string; timestamp: number };

export const MAX_DESCRIPTION = 280;
export const PROFILE_MAX_AGE_SECONDS = 600;

/** Exact text the creator signs (EIP-191 personal_sign). Same function on the web and the server. */
export function profileMessage(coin: string, p: Profile): string {
  return [
    'CAISSON coin profile update',
    `Coin: ${coin.toLowerCase()}`,
    `Website: ${p.links.website ?? ''}`,
    `X: ${p.links.x ?? ''}`,
    `Telegram: ${p.links.telegram ?? ''}`,
    `Description: ${p.description}`,
    `Time: ${p.timestamp}`,
  ].join('\n');
}

const httpsUrl = (v: string) => {
  try {
    const u = new URL(v);
    return u.protocol === 'https:' && u.hostname.includes('.') ? u.toString() : null;
  } catch {
    return null;
  }
};

/** Cleans links to a safe canonical form, or returns an error text. */
export function cleanLinks(raw: unknown): ProfileLinks | string {
  const r = (raw ?? {}) as Record<string, unknown>;
  const out: ProfileLinks = {};
  const str = (k: string) => (typeof r[k] === 'string' ? (r[k] as string).trim() : '');
  const web = str('website');
  if (web) {
    const u = httpsUrl(web);
    if (!u || u.length > 200) return 'website must be an https link';
    out.website = u;
  }
  const x = str('x').replace(/^@/, '');
  if (x) {
    const m = x.match(/^(?:https:\/\/(?:x|twitter)\.com\/)?([A-Za-z0-9_]{1,15})\/?$/);
    if (!m) return 'x must be a handle or an x.com link';
    out.x = `https://x.com/${m[1]}`;
  }
  const tg = str('telegram').replace(/^@/, '');
  if (tg) {
    const m = tg.match(/^(?:https:\/\/t\.me\/)?([A-Za-z0-9_+]{3,64})\/?$/);
    if (!m) return 'telegram must be a handle or a t.me link';
    out.telegram = `https://t.me/${m[1]}`;
  }
  return out;
}

/** Collapses whitespace and strips control characters; length checked by the caller. */
export function cleanText(v: unknown): string {
  return typeof v === 'string' ? v.replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, '').replace(/\s+/g, ' ').trim() : '';
}
