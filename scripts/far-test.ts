/**
 * Paying from another network (web/src/lib/app/far.ts), the same code the app runs.
 *
 *   npx tsx scripts/far-test.ts check     changed answers must be refused; approvals are exact (one live price, no money)
 *   npx tsx scripts/far-test.ts prices    a live price for every asset, read only
 *   npx tsx scripts/far-test.ts buy       local fork: OKB that "arrived" buys a coin of every kind of pair (needs :8546 and :5610)
 */
import { createPublicClient, createWalletClient, decodeFunctionData, defineChain, formatEther, formatUnits, http, parseEther, parseUnits, type Hex } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { erc20Abi, NATIVE } from '../web/src/lib/app/chain';
import { assetOf, checkOffer, FAR_ASSETS, farApprovals, FarError, farOffer, farState, isCoin, LIFI_DIAMOND, netOf } from '../web/src/lib/app/far';
import { buildTrade, NO_TAX, okbRoute, quoteRoute } from '../web/src/lib/app/market';

const get = (u: string, i?: { signal?: AbortSignal }) => fetch(u, i);
// anvil's well-known test key #8 (public, never holds real value)
const account = privateKeyToAccount('0xdbda1821b80551c9d65939329250298aa3472ba22feea921c0cf5d620ea67b97');
const me = account.address, stranger = '0x000000000000000000000000000000000000bEEF' as Hex;
let bad = 0;
const say = (ok: boolean, what: string) => { if (!ok) bad++; console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`); };

async function check() {
  const a = assetOf('8453-ETH')!, u = assetOf('8453-USDC')!, amt = 10n ** 16n, usdc = 25_000_000n;
  let raw: unknown, rawU: unknown;
  const keep = (set: (x: unknown) => void) => async (x: string) => { const r = await fetch(x); set(await r.clone().json()); return r; };
  const o = await farOffer(keep((x) => (raw = x)), a, me, amt, 1);
  await farOffer(keep((x) => (rawU = x)), u, me, usdc, 1);
  say(o.tx.value === amt && o.tx.to === LIFI_DIAMOND && o.okb > o.okbMin, `the real answer is accepted (${formatEther(o.okb)} OKB)`);
  type J = Record<string, any>;
  const refuse = (what: string, change: (j: J) => void, token = false) => {
    const j = structuredClone(token ? rawU : raw) as J;
    change(j);
    try {
      checkOffer(j, token ? u : a, me, token ? usdc : amt, 1);
      say(false, `refused: ${what}`);
    } catch (e) {
      say(e instanceof FarError, `refused: ${what} (${(e as Error).message})`);
    }
  };
  refuse('another receiver', (j) => (j.action.toAddress = stranger));
  refuse('another receiver only in the calldata', (j) => (j.transactionRequest.data = j.transactionRequest.data.toLowerCase().replaceAll(me.slice(2).toLowerCase(), stranger.slice(2).toLowerCase())));
  // the record inside the calldata: word 0 points at it, word 5 is the receiver, word 7 the destination network
  const poke = (i: number, v: bigint) => (j: J) => {
    const x = j.transactionRequest.data as string, at = 10 + Number(BigInt('0x' + x.slice(10, 74))) * 2 + i * 64;
    j.transactionRequest.data = x.slice(0, at) + v.toString(16).padStart(64, '0') + x.slice(at + 64);
  };
  refuse('receiver swapped, our address still somewhere else in the data', (j) => { poke(5, BigInt(stranger))(j); j.transactionRequest.data += me.slice(2).toLowerCase().padStart(64, '0'); });
  refuse('destination network swapped in the calldata', poke(7, 1n));
  refuse('an extra call at the destination', poke(9, 1n));
  refuse('transaction to another contract', (j) => (j.transactionRequest.to = stranger));
  refuse('a larger value', (j) => (j.transactionRequest.value = '0x' + (amt * 2n).toString(16)));
  refuse('another amount', (j) => (j.action.fromAmount = '1'));
  refuse('another destination network', (j) => (j.action.toChainId = 1));
  refuse('not OKB', (j) => (j.action.toToken.address = u.address));
  refuse('another origin asset', (j) => (j.action.fromToken.address = u.address));
  refuse('transaction on another network', (j) => (j.transactionRequest.chainId = 1));
  refuse('minimum far too low', (j) => (j.estimate.toAmountMin = '1'));
  refuse('cost far too high', (j) => (j.estimate.toAmountUSD = '5'));
  refuse('approval for another contract', (j) => (j.estimate.approvalAddress = stranger), true);
  refuse('ETH attached to a USDC payment', (j) => (j.transactionRequest.value = '0x1'), true);
  refuse('an empty answer', (j) => { for (const k in j) delete j[k]; });

  const amount = (d: Hex) => decodeFunctionData({ abi: erc20Abi, data: d }).args as readonly [Hex, bigint];
  const one = farApprovals(u, usdc, 0n);
  say(one.length === 1 && one[0]!.to === u.address && amount(one[0]!.data)[0] === LIFI_DIAMOND && amount(one[0]!.data)[1] === usdc, 'USDC approval is exactly the amount');
  say(farApprovals(u, usdc, usdc).length === 0 && farApprovals(a, amt, 0n).length === 0, 'no approval when it is enough already, or for ETH');
  const old = farApprovals(assetOf('1-USDT')!, 5n, 3n);
  say(old.length === 2 && amount(old[0]!.data)[1] === 0n && amount(old[1]!.data)[1] === 5n, 'Ethereum USDT: a leftover approval goes to zero first');

  // states, from made-up answers
  const h = ('0x' + '11'.repeat(32)) as Hex;
  const state = (j: unknown, status = 200) => farState(async () => new Response(JSON.stringify(j), { status }), h, 8453);
  const base = { sending: { txHash: h }, receiving: { chainId: 196, amount: '7', token: { address: NATIVE } } };
  say((await state({ ...base, status: 'DONE', substatus: 'COMPLETED' })).at === 'arrived', 'state: arrived');
  say((await state({ ...base, status: 'DONE', substatus: 'REFUNDED' })).at === 'returned', 'state: returned');
  say((await state({ ...base, status: 'DONE', substatus: 'PARTIAL', receiving: { chainId: 196, amount: '7', token: { address: u.address } } })).at === 'stuck', 'state: another token arrived');
  say((await state({ ...base, status: 'FAILED' })).at === 'stuck', 'state: failed');
  say((await state({ ...base, sending: { txHash: '0xabc' }, status: 'DONE' })).at === 'crossing', "state: somebody else's transfer is ignored");
  say((await state({ message: 'not found' }, 404)).at === 'crossing', 'state: not seen yet');
}

async function prices() {
  const usd: Record<string, number> = { ETH: 0.0125, BNB: 0.045, USDC: 20, USDT: 20 };
  await Promise.all(FAR_ASSETS.map(async (a, i) => {
    await new Promise((f) => setTimeout(f, i * 700));
    try {
      const o = await farOffer(get, a, me, parseUnits(String(usd[a.symbol]), a.decimals), 1);
      say(true, `${a.symbol.padEnd(4)} ${netOf(a.net).name.padEnd(9)} $${o.inUsd.toFixed(2)} -> ${Number(formatEther(o.okb)).toFixed(4)} OKB, cost $${o.costUsd.toFixed(2)} + network $${o.gasUsd.toFixed(3)}, ${o.seconds} s, ${o.via}`);
    } catch (e) {
      say(false, `${a.symbol} ${netOf(a.net).name}: ${(e as FarError).why} ${(e as Error).message}`);
    }
  }));
}

async function buy() {
  const RPC = process.env.CAISSON_FORK_RPC || 'http://127.0.0.1:8546', INDEXER = process.env.CAISSON_INDEXER || 'http://localhost:5610';
  if (!/^http:\/\/(127\.0\.0\.1|localhost):/.test(RPC)) throw new Error('only against a local anvil');
  const d = JSON.parse(readFileSync(join(dirname(fileURLToPath(import.meta.url)), '..', 'contracts', 'deployments', 'fork.json'), 'utf8')) as Record<string, Hex>;
  const chain = defineChain({ id: 196, name: 'X Layer fork', nativeCurrency: { name: 'OKB', symbol: 'OKB', decimals: 18 }, rpcUrls: { default: { http: [RPC] } } });
  const pub = createPublicClient({ chain, transport: http(RPC), pollingInterval: 100 });
  const wallet = createWalletClient({ chain, account, transport: http(RPC) });
  const coins = (await (await fetch(`${INDEXER}/coins?limit=100`)).json()) as { address: Hex; symbol: string; quote: string; quoteSymbol: string }[];
  const kinds = [...new Map(coins.map((c) => [c.quoteSymbol, c])).values()];
  for (const c of kinds) {
    try {
      // a wallet with nothing but the OKB that arrived
      const okb = parseEther('0.05');
      await pub.request({ method: 'anvil_setBalance', params: [me, `0x${okb.toString(16)}`] } as never);
      const pay = okb - 2_000_000_000_000_000n;
      const route = okbRoute(c.address, c.quote, d.hook!);
      const out = await quoteRoute(pub, route, pay, 'buy', NO_TAX, 0);
      const bal = () => pub.readContract({ abi: erc20Abi, address: c.address, functionName: 'balanceOf', args: [me] });
      const before = await bal(), now = (await pub.getBlock()).timestamp;
      const call = buildTrade({ side: 'buy', route, money: NATIVE, amountIn: pay, minOut: (out * 97n) / 100n, feeTo: d.hook!, feeBps: 0, deadline: now + 1200n });
      const r = await pub.waitForTransactionReceipt({ hash: await wallet.sendTransaction(call) });
      const got = (await bal()) - before, left = await pub.getBalance({ address: me });
      say(r.status === 'success' && got * 1000n >= out * 995n, `$${c.symbol} (${c.quoteSymbol}): ${Number(formatUnits(got, 18)).toFixed(0)} coins, of the quote ${(Number((got * 10000n) / out) / 100).toFixed(2)}%, left ${Number(formatEther(left)).toFixed(4)} OKB`);
    } catch (e) {
      say(false, `$${c.symbol} (${c.quoteSymbol}): ${(e as Error).message.split('\n')[0]}`);
    }
  }
}

const what = process.argv[2];
await (what === 'prices' ? prices() : what === 'buy' ? buy() : check());
console.log(bad ? `${bad} FAILED` : 'all passed');
process.exit(bad ? 1 : 0);
