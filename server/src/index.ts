import { serve } from '@hono/node-server';
import { Hono } from 'hono';
import { cors } from 'hono/cors';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync, renameSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { createPublicClient, isAddress, type Hex, type PublicClient } from 'viem';
import { caissonAffiliateAbi, caissonLauncherAbi } from '../../shared/abi';
import { getDeployment, networkName, rpcsFor } from '../../shared/deployments';
import { cleanLinks, cleanText, MAX_DESCRIPTION, PROFILE_MAX_AGE_SECONDS, profileMessage, type Profile } from '../../shared/profile';
import { adminRoutes } from './admin-routes';
import { marketRoutes } from './market';
import { transportOver } from './rpc';
import { scanToken, type ScanResult } from './scan';

/**
 * CAISSON metadata server.
 * - POST /upload    image (PNG, JPEG, WEBP, GIF; max 5 MB) -> content-addressed file under /i/
 * - POST /metadata  launch metadata JSON (name, ticker, description, category, image, links) -> /m/<sha256>.json,
 *                   the URI the launch transaction writes on chain. Content-addressed, so it can never change.
 * - GET/POST /profile/:coin  links + description the creator may change later, signed by the coin's creator
 *                   (checked on chain; smart wallets via ERC-1271).
 * - GET /scan/:token  CAISSON Scan of any X Layer token (see scan.ts), cached 5 minutes.
 * - GET /market/*   every Uniswap token on X Layer: list, pools, candles, live trades (see market.ts).
 * - GET /hidden     coins the admin hid from the website (signed by the launcher owner; nothing changes on chain).
 * - GET /admin      the owner's admin page; /admin/state reads the chain, /admin/tx only builds calldata that the
 *                   owner signs in their own wallet.
 * Files live in CAISSON_DATA (default ./data). Nothing here holds keys or funds.
 */

const net = networkName();
const d = getDeployment(net);
const PORT = Number(process.env.PORT || 5620);
const PUBLIC_URL = (process.env.CAISSON_PUBLIC_URL || `http://localhost:${PORT}`).replace(/\/$/, '');
const DATA = resolve(process.env.CAISSON_DATA || 'data');
const ORIGINS = (process.env.CAISSON_WEB_ORIGIN || 'http://localhost:5600').split(',').map((s) => s.trim());
const MAX_IMAGE = 5 * 1024 * 1024;
const CATEGORIES = new Set(['meme', 'ai', 'defi', 'other']);
const INDEXER = (process.env.CAISSON_INDEXER || 'http://localhost:5610').replace(/\/$/, '');
const client = createPublicClient({ transport: transportOver(rpcsFor(net)) }) as PublicClient;

for (const dir of ['images', 'meta', 'profiles']) mkdirSync(join(DATA, dir), { recursive: true });

const app = new Hono();
app.use('*', cors({ origin: ORIGINS, allowMethods: ['GET', 'POST'], maxAge: 600 }));

// ------------------------------------------------------------------ small in-memory rate limit per IP

const hits = new Map<string, number[]>();
function limited(ip: string, bucket: string, max: number, windowMs: number) {
  const key = `${bucket}:${ip}`;
  const now = Date.now();
  const list = (hits.get(key) ?? []).filter((t) => now - t < windowMs);
  if (list.length >= max) return true;
  list.push(now);
  hits.set(key, list);
  if (hits.size > 50_000) hits.clear();
  return false;
}
const ipOf = (c: { req: { header: (n: string) => string | undefined } }) =>
  (c.req.header('x-forwarded-for') ?? '').split(',')[0]!.trim() || c.req.header('x-real-ip') || 'local';

/** Writes atomically (temp file then rename), so a reader never sees half a file. */
function writeAtomic(path: string, body: Buffer | string) {
  const tmp = `${path}.${process.pid}.tmp`;
  writeFileSync(tmp, body);
  renameSync(tmp, path);
}

// ------------------------------------------------------------------ images

/** File type from the first bytes (the browser's declared type is not trusted). */
function sniff(b: Buffer): { ext: string; type: string } | null {
  if (b.length > 8 && b[0] === 0x89 && b.toString('ascii', 1, 4) === 'PNG') return { ext: 'png', type: 'image/png' };
  if (b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return { ext: 'jpg', type: 'image/jpeg' };
  if (b.length > 12 && b.toString('ascii', 0, 4) === 'RIFF' && b.toString('ascii', 8, 12) === 'WEBP') return { ext: 'webp', type: 'image/webp' };
  if (b.length > 6 && b.toString('ascii', 0, 4) === 'GIF8') return { ext: 'gif', type: 'image/gif' };
  return null;
}
const TYPES: Record<string, string> = { png: 'image/png', jpg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif', json: 'application/json' };

app.post('/upload', async (c) => {
  if (limited(ipOf(c), 'upload', 20, 3_600_000)) return c.json({ error: 'too many uploads, try again later' }, 429);
  const len = Number(c.req.header('content-length') ?? 0);
  if (len > MAX_IMAGE + 64 * 1024) return c.json({ error: 'image is larger than 5 MB' }, 413);
  const body = await c.req.parseBody();
  const file = body['image'];
  if (!(file instanceof File)) return c.json({ error: 'send the image as form field "image"' }, 400);
  if (file.size > MAX_IMAGE) return c.json({ error: 'image is larger than 5 MB' }, 413);
  const buf = Buffer.from(await file.arrayBuffer());
  const kind = sniff(buf);
  if (!kind) return c.json({ error: 'only PNG, JPEG, WEBP or GIF images' }, 415);
  const hash = createHash('sha256').update(buf).digest('hex');
  const name = `${hash}.${kind.ext}`;
  const path = join(DATA, 'images', name);
  if (!existsSync(path)) writeAtomic(path, buf);
  return c.json({ image: `${PUBLIC_URL}/i/${name}`, hash });
});

app.get('/i/:file', (c) => {
  const file = c.req.param('file');
  const m = file.match(/^([0-9a-f]{64})\.(png|jpg|webp|gif)$/);
  if (!m) return c.json({ error: 'not found' }, 404);
  const path = join(DATA, 'images', file);
  if (!existsSync(path)) return c.json({ error: 'not found' }, 404);
  return new Response(readFileSync(path), {
    headers: { 'Content-Type': TYPES[m[2]!]!, 'Cache-Control': 'public, max-age=31536000, immutable', 'X-Content-Type-Options': 'nosniff' },
  });
});

// ------------------------------------------------------------------ launch metadata

app.post('/metadata', async (c) => {
  if (limited(ipOf(c), 'meta', 30, 3_600_000)) return c.json({ error: 'too many requests, try again later' }, 429);
  let raw: Record<string, unknown>;
  try {
    raw = await c.req.json();
  } catch {
    return c.json({ error: 'send JSON' }, 400);
  }
  const name = cleanText(raw.name);
  const symbol = cleanText(raw.symbol).replace(/^\$/, '');
  const description = cleanText(raw.description);
  const category = cleanText(raw.category).toLowerCase() || 'meme';
  const image = typeof raw.image === 'string' ? raw.image : '';
  if (!name || Buffer.byteLength(name) > 32) return c.json({ error: 'name: 1 to 32 bytes' }, 400);
  if (!symbol || Buffer.byteLength(symbol) > 10) return c.json({ error: 'ticker: 1 to 10 bytes' }, 400);
  if (description.length > MAX_DESCRIPTION) return c.json({ error: `description: at most ${MAX_DESCRIPTION} characters` }, 400);
  if (!CATEGORIES.has(category)) return c.json({ error: 'category: meme, ai, defi or other' }, 400);
  if (!image.startsWith(`${PUBLIC_URL}/i/`) || !existsSync(join(DATA, 'images', image.slice(`${PUBLIC_URL}/i/`.length)))) {
    return c.json({ error: 'upload the image first (POST /upload)' }, 400);
  }
  const links = cleanLinks(raw.links);
  if (typeof links === 'string') return c.json({ error: links }, 400);
  // Fixed key order so the same content always gives the same hash.
  const doc = { name, symbol, description, category, image, links, version: 1 };
  const text = JSON.stringify(doc);
  const hash = createHash('sha256').update(text).digest('hex');
  const path = join(DATA, 'meta', `${hash}.json`);
  if (!existsSync(path)) writeAtomic(path, text);
  return c.json({ uri: `${PUBLIC_URL}/m/${hash}.json`, hash, metadata: doc });
});

app.get('/m/:file', (c) => {
  const file = c.req.param('file');
  if (!/^[0-9a-f]{64}\.json$/.test(file)) return c.json({ error: 'not found' }, 404);
  const path = join(DATA, 'meta', file);
  if (!existsSync(path)) return c.json({ error: 'not found' }, 404);
  return new Response(readFileSync(path), {
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'public, max-age=31536000, immutable' },
  });
});

// ------------------------------------------------------------------ editable profile (creator-signed)

const profilePath = (coin: string) => join(DATA, 'profiles', `${coin.toLowerCase()}.json`);

app.get('/profile/:coin', (c) => {
  const coin = c.req.param('coin');
  if (!isAddress(coin)) return c.json({ error: 'bad address' }, 400);
  const path = profilePath(coin);
  if (!existsSync(path)) return c.json({ profile: null });
  return c.json({ profile: JSON.parse(readFileSync(path, 'utf8')) });
});

app.post('/profile/:coin', async (c) => {
  if (limited(ipOf(c), 'profile', 30, 3_600_000)) return c.json({ error: 'too many requests, try again later' }, 429);
  const coin = c.req.param('coin');
  if (!isAddress(coin)) return c.json({ error: 'bad address' }, 400);
  let raw: Record<string, unknown>;
  try {
    raw = await c.req.json();
  } catch {
    return c.json({ error: 'send JSON' }, 400);
  }
  const links = cleanLinks(raw.links);
  if (typeof links === 'string') return c.json({ error: links }, 400);
  const description = cleanText(raw.description);
  if (description.length > MAX_DESCRIPTION) return c.json({ error: `description: at most ${MAX_DESCRIPTION} characters` }, 400);
  const timestamp = Number(raw.timestamp);
  const now = Math.floor(Date.now() / 1000);
  if (!Number.isInteger(timestamp) || Math.abs(now - timestamp) > PROFILE_MAX_AGE_SECONDS) {
    return c.json({ error: 'signature expired, sign again' }, 400);
  }
  const signature = typeof raw.signature === 'string' && /^0x[0-9a-fA-F]+$/.test(raw.signature) ? (raw.signature as Hex) : null;
  if (!signature) return c.json({ error: 'missing signature' }, 400);
  const path = profilePath(coin);
  const prev = existsSync(path) ? (JSON.parse(readFileSync(path, 'utf8')) as Profile & { creator: string }) : null;
  if (prev && timestamp <= prev.timestamp) return c.json({ error: 'an equal or newer update is already saved' }, 409);

  let creator: Hex;
  try {
    creator = await client.readContract({ abi: caissonLauncherAbi, address: d.launcher, functionName: 'creatorOf', args: [coin as Hex] });
    // while a coin shares its tax with affiliates, that contract holds the role for the real creator
    if (d.affiliate && creator.toLowerCase() === d.affiliate.toLowerCase()) {
      creator = (await client.readContract({ abi: caissonAffiliateAbi, address: d.affiliate, functionName: 'offers', args: [coin as Hex] }))[0];
    }
  } catch {
    return c.json({ error: 'could not read the coin creator, try again' }, 503);
  }
  if (/^0x0{40}$/i.test(creator)) return c.json({ error: 'not a CAISSON coin' }, 404);
  const profile: Profile = { links, description, timestamp };
  const ok = await client.verifyMessage({ address: creator, message: profileMessage(coin, profile), signature }).catch(() => false);
  if (!ok) return c.json({ error: 'signature is not from the coin creator' }, 403);
  writeAtomic(path, JSON.stringify({ ...profile, creator: creator.toLowerCase() }));
  return c.json({ profile: { ...profile, creator: creator.toLowerCase() } });
});

// ------------------------------------------------------------------ Scan (any X Layer token)

const scanCache = new Map<string, { at: number; result: ScanResult }>();
const scanning = new Map<string, Promise<ScanResult>>();

app.get('/scan/:token', async (c) => {
  const token = c.req.param('token');
  if (!isAddress(token)) return c.json({ error: 'bad address' }, 400);
  const key = token.toLowerCase();
  const hit = scanCache.get(key);
  if (hit && Date.now() - hit.at < 300_000) return c.json(hit.result);
  if (limited(ipOf(c), 'scan', 20, 600_000)) return c.json({ error: 'too many scans, try again in a few minutes' }, 429);
  let job = scanning.get(key);
  if (!job) {
    job = scanToken(client, d, INDEXER, token, market.known(token));
    scanning.set(key, job);
  }
  try {
    const result = await job;
    scanCache.set(key, { at: Date.now(), result });
    if (scanCache.size > 5_000) scanCache.clear();
    return c.json(result);
  } catch (e) {
    return c.json({ error: `scan failed: ${(e as Error).message.split('\n')[0]}` }, 502);
  } finally {
    scanning.delete(key);
  }
});

adminRoutes({ app, client, d, net, DATA, writeAtomic, limited, ipOf });
const market = marketRoutes({ app, client, d, DATA, writeAtomic, limited, ipOf });

app.get('/info', (c) => c.json({ ok: true, network: net, publicUrl: PUBLIC_URL }));

serve({ fetch: app.fetch, port: PORT, hostname: process.env.HOST || '127.0.0.1' });
console.log(`CAISSON metadata server on ${PUBLIC_URL} (${net}), data in ${DATA}`);
