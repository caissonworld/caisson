/**
 * Buys a CAISSON coin paired with a stock or a meme coin with OKB and sells it back for OKB, each in one transaction, with the same
 * route builder the app uses (web/src/lib/app/market.ts: pairCoinRoute + buildTrade), then checks what arrived
 * against the quote the app would have shown. Local fork only (anvil's public test keys).
 *
 *   npx tsx scripts/stock-zap-test.ts          every stock-paired and meme-paired coin the indexer knows (needs :5610)
 */
import { createPublicClient, createWalletClient, defineChain, formatEther, http, parseEther, type Hex } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { erc20Abi, NATIVE, permit2Abi, XL } from '../web/src/lib/app/chain';
import { buildTrade, MX, NO_TAX, pairCoinRoute, quoteRoute, reversed } from '../web/src/lib/app/market';
import { memeQuote, stockQuote } from '../web/src/lib/app/quotes';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const RPC = process.env.CAISSON_FORK_RPC || 'http://127.0.0.1:8546';
const INDEXER = process.env.CAISSON_INDEXER || 'http://localhost:5610';
if (!/^http:\/\/(127\.0\.0\.1|localhost):/.test(RPC)) throw new Error('stock-zap-test only runs against a local anvil');
const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const d = JSON.parse(readFileSync(join(root, 'contracts', 'deployments', 'fork.json'), 'utf8')) as Record<string, Hex>;
const chain = defineChain({ id: 196, name: 'X Layer fork', nativeCurrency: { name: 'OKB', symbol: 'OKB', decimals: 18 }, rpcUrls: { default: { http: [RPC] } } });
const pub = createPublicClient({ chain, transport: http(RPC), pollingInterval: 100 }); // the fork mines at once; the default waits 4 s per transaction
// anvil's well-known test key #8 (public, never holds real value)
const account = privateKeyToAccount('0xdbda1821b80551c9d65939329250298aa3472ba22feea921c0cf5d620ea67b97');
const wallet = createWalletClient({ chain, account, transport: http(RPC) });
const mined = async (hash: Hex, what: string) => {
  const r = await pub.waitForTransactionReceipt({ hash });
  if (r.status !== 'success') throw new Error(`${what} reverted`);
  return r;
};
const near = (a: bigint, b: bigint) => (a > b ? a - b : b - a) * 1000n <= (a > b ? a : b); // within 0.1%

async function main() {
  type Row = { address: Hex; symbol: string; quote: Hex; quoteSymbol: string };
  const list = async (kind: string) => (await (await fetch(`${INDEXER}/coins?quote=${kind}&limit=50`)).json()) as Row[];
  const coins = [...(await list('meme')), ...(await list('stock'))];
  if (!coins.length) throw new Error('no such coins on this fork: run the seed first');
  let failed = 0;
  for (const c of coins) {
    const route = pairCoinRoute(c.address, c.quote, d.hook!);
    if (!route) throw new Error(`no OKB route for ${c.quoteSymbol}`);
    const spend = parseEther('0.5');
    const deadline = BigInt(Number((await pub.getBlock()).timestamp) + 3600);
    // ---- buy with OKB
    const expectBuy = await quoteRoute(pub as never, route, spend, 'buy', NO_TAX, 0);
    const before = await pub.readContract({ abi: erc20Abi, address: c.address, functionName: 'balanceOf', args: [account.address] });
    const buy = buildTrade({ side: 'buy', route, money: NATIVE, amountIn: spend, minOut: (expectBuy * 99n) / 100n, feeTo: d.hook!, feeBps: 0, deadline });
    await mined(await wallet.sendTransaction({ to: buy.to, data: buy.data, value: buy.value }), `buy ${c.symbol}`);
    const got = (await pub.readContract({ abi: erc20Abi, address: c.address, functionName: 'balanceOf', args: [account.address] })) - before;
    // ---- sell it all back for OKB (coin -> Permit2 -> router, as the app does)
    await mined(await wallet.writeContract({ abi: erc20Abi, address: c.address, functionName: 'approve', args: [XL.permit2 as Hex, (1n << 256n) - 1n] }), 'approve');
    await mined(await wallet.writeContract({ abi: permit2Abi, address: XL.permit2 as Hex, functionName: 'approve', args: [c.address, XL.universalRouter as Hex, (1n << 160n) - 1n, 281474976710655] }), 'permit2');
    const back = reversed(route);
    const expectSell = await quoteRoute(pub as never, back, got, 'sell', NO_TAX, 0);
    const okb0 = await pub.getBalance({ address: account.address });
    const sell = buildTrade({ side: 'sell', route: back, money: NATIVE, amountIn: got, minOut: (expectSell * 99n) / 100n, feeTo: d.hook!, feeBps: 0, deadline });
    const r = await mined(await wallet.sendTransaction({ to: sell.to, data: sell.data, value: sell.value }), `sell ${c.symbol}`);
    const paid = (await pub.getBalance({ address: account.address })) - okb0 + r.gasUsed * r.effectiveGasPrice;
    // nothing may be left behind in the router
    const via = [c.address, c.quote, ...(stockQuote(c.quote) ? [stockQuote(c.quote)!.stable] : []), ...(memeQuote(c.quote) ? [MX.wokb] : [])] as Hex[];
    const left = await Promise.all(via.map((t) => pub.readContract({ abi: erc20Abi, address: t, functionName: 'balanceOf', args: [XL.universalRouter as Hex] })));
    const ok = near(got, expectBuy) && near(paid, expectSell) && left.every((x) => x === 0n);
    if (!ok) failed++;
    console.log(`${ok ? 'PASS' : 'FAIL'} ${c.symbol} (${c.quoteSymbol}): 0.5 OKB -> ${formatEther(got)} coins (quote ${formatEther(expectBuy)}); sold back for ${formatEther(paid)} OKB (quote ${formatEther(expectSell)}); router leftovers ${left.join('/')}`);
  }
  if (failed) process.exit(1);
}
main().catch((e) => { console.error(e); process.exit(1); });
