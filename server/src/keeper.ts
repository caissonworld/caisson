import { createPublicClient, createWalletClient, defineChain, type Hex } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { transportOver } from './rpc';
import { caissonHookAbi, caissonLauncherAbi } from '../../shared/abi';
import { getDeployment, NATIVE, networkName, rpcsFor } from '../../shared/deployments';
import { TOKEN_QUOTES, tokenDollar } from '../../shared/quotes';

/**
 * CAISSON keeper: runs buyback-and-burn for dividend coins. Only the keeper address set in the launcher may call
 * it (a creator could sandwich their own buyback). Every round, for each dividend coin whose burn reserve is above
 * the minimum, it simulates the buyback from the keeper address, asks for at least 97% of the simulated output,
 * and sends it. Gas on X Layer is about 0.000003 OKB per buyback; the keeper wallet needs a little OKB for gas.
 *
 * Env: CAISSON_KEEPER_KEY (the keeper wallet's private key, server only, never in the repo),
 *      CAISSON_NETWORK, CAISSON_RPC, CAISSON_INDEXER (default http://localhost:5610),
 *      KEEPER_INTERVAL_S (default 900), KEEPER_ONCE=1 (one round, then exit).
 */

const net = networkName();
const d = getDeployment(net);
const INDEXER = (process.env.CAISSON_INDEXER || 'http://localhost:5610').replace(/\/$/, '');
const INTERVAL = Number(process.env.KEEPER_INTERVAL_S || 900) * 1000;
/** Smallest reserve worth a buyback, per quote. */
const MIN_RESERVE: Record<string, bigint> = {
  [NATIVE]: 10n ** 16n, // 0.01 OKB
  [d.usdc.toLowerCase()]: 1_000_000n, // 1 USDC
  ...Object.fromEntries(TOKEN_QUOTES.map((s) => [s.address, tokenDollar(s)])), // about $1 of a stock token or meme coin
};
const SLIPPAGE_BPS = 300n;

const key = process.env.CAISSON_KEEPER_KEY as Hex | undefined;
if (!key || !/^0x[0-9a-fA-F]{64}$/.test(key)) {
  console.error('CAISSON_KEEPER_KEY is missing or not a 32-byte hex key');
  process.exit(1);
}
const account = privateKeyToAccount(key);
const chain = defineChain({
  id: 196,
  name: 'X Layer',
  nativeCurrency: { name: 'OKB', symbol: 'OKB', decimals: 18 },
  rpcUrls: { default: { http: rpcsFor(net) } },
});
const pub = createPublicClient({ chain, transport: transportOver(rpcsFor(net)) });
const wallet = createWalletClient({ chain, account, transport: transportOver(rpcsFor(net)) });

type CoinRow = { address: Hex; symbol: string; quote: string };

async function dividendCoins(): Promise<CoinRow[]> {
  const out: CoinRow[] = [];
  for (let offset = 0; offset < 10_000; offset += 200) {
    const r = await fetch(`${INDEXER}/coins?filter=dividend&limit=200&offset=${offset}`);
    if (!r.ok) throw new Error(`indexer ${r.status}`);
    const rows = (await r.json()) as CoinRow[];
    out.push(...rows);
    if (rows.length < 200) break;
  }
  return out;
}

async function round() {
  const keeper = await pub.readContract({ abi: caissonLauncherAbi, address: d.launcher, functionName: 'keeper' });
  if (keeper.toLowerCase() !== account.address.toLowerCase()) {
    console.error(`this wallet ${account.address} is not the launcher's keeper (${keeper}); nothing to do`);
    return;
  }
  const coins = await dividendCoins();
  let done = 0;
  for (const c of coins) {
    const reserve = await pub.readContract({ abi: caissonHookAbi, address: d.hook, functionName: 'burnReserve', args: [c.address] });
    if (reserve < (MIN_RESERVE[c.quote.toLowerCase()] ?? 2n ** 255n)) continue;
    try {
      const { result: expected } = await pub.simulateContract({
        account,
        abi: caissonHookAbi,
        address: d.hook,
        functionName: 'buybackAndBurn',
        args: [c.address, reserve, 0n],
      });
      const minOut = (expected * (10_000n - SLIPPAGE_BPS)) / 10_000n;
      const hash = await wallet.writeContract({
        abi: caissonHookAbi,
        address: d.hook,
        functionName: 'buybackAndBurn',
        args: [c.address, reserve, minOut],
      });
      const receipt = await pub.waitForTransactionReceipt({ hash });
      console.log(`${c.symbol}: spent ${reserve} burned ~${expected} (${receipt.status}) ${hash}`);
      done++;
    } catch (e) {
      console.error(`${c.symbol}: buyback failed: ${(e as Error).message.split('\n')[0]}`);
    }
  }
  console.log(`round done: ${coins.length} dividend coins, ${done} buybacks`);
}

async function main() {
  console.log(`CAISSON keeper ${account.address} on ${net}`);
  for (;;) {
    try {
      await round();
    } catch (e) {
      console.error(`round failed: ${(e as Error).message}`);
    }
    if (process.env.KEEPER_ONCE === '1') return;
    await new Promise((r) => setTimeout(r, INTERVAL));
  }
}

void main();
