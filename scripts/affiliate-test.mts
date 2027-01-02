/**
 * The affiliate feature end to end on the local fork: the real Uniswap router and the code the app runs
 * (web/src/lib/app/affiliate.ts + market.ts), on one coin of every kind of pair.
 *
 *   npx tsx scripts/affiliate-test.mts            needs :8546 with the seed, and :5610
 *   npx tsx scripts/affiliate-test.mts --live     the launch contracts and coins that are live on X Layer, as copied by
 *                                                 the fork: deploys a fresh CaissonAffiliate beside them first
 *
 * Everything happens inside one snapshot, which is undone at the end.
 *
 * Every trade is checked against the same trade made directly on the router (from a snapshot): the trader must get
 * exactly the same amount, and the affiliate exactly their share of the creator tax that trade paid.
 */
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createPublicClient, createWalletClient, defineChain, encodeAbiParameters, http, parseAbi, parseAbiParameters, parseEther, type Abi, type Hex } from 'viem';
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts';
import { affiliateAbi, erc20Abi, hookAbi, launcherAbi, NATIVE, permit2Abi, XL } from '../web/src/lib/app/chain';
import { affiliateCut, buildShared, earnerOf } from '../web/src/lib/app/affiliate';
import { buildTrade, NO_TAX, okbRoute, ownRoute, quoteRoute, reversed, type Hop } from '../web/src/lib/app/market';
import type { Coin } from '../web/src/lib/app/types';

const RPC = process.env.CAISSON_FORK_RPC || 'http://127.0.0.1:8546';
const LIVE = process.argv.includes('--live');
const COINS = LIVE ? 'https://caisson.world/api/x/coins?limit=100&sort=mcap' : `${process.env.CAISSON_INDEXER || 'http://localhost:5610'}/coins?limit=50&sort=mcap`;
if (!/^http:\/\/(127\.0\.0\.1|localhost):/.test(RPC)) throw new Error('affiliate-test only runs against a local anvil');
const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const d = JSON.parse(readFileSync(join(root, 'contracts', 'deployments', LIVE ? '196.json' : 'fork.json'), 'utf8')) as Record<'launcher' | 'hook' | 'affiliate', Hex>;
const chain = defineChain({ id: 196, name: 'X Layer fork', nativeCurrency: { name: 'OKB', symbol: 'OKB', decimals: 18 }, rpcUrls: { default: { http: [RPC] } } });
const pub = createPublicClient({ chain, transport: http(RPC), pollingInterval: 50 });
const rpc = (method: string, params: unknown[] = []) => pub.request({ method, params } as never) as Promise<unknown>;
const fresh = async () => {
  const account = privateKeyToAccount(generatePrivateKey()); // a throwaway wallet that only exists on the fork
  await rpc('anvil_setBalance', [account.address, `0x${parseEther('100').toString(16)}`]);
  return createWalletClient({ chain, account, transport: http(RPC) });
};
type W = Awaited<ReturnType<typeof fresh>>;
/** The revert reason, short: shows that a call failed on the guard it should fail on. */
const why = (e: unknown) => String((e as Error).message).match(/custom error (0x[0-9a-f]{8})|signature:\s*(0x[0-9a-f]{8})|Error: (\w+)\(|reason:\s*([^\n]+)/i)?.slice(1).find(Boolean) ?? 'reverted';
let bad = 0;
const say = (ok: boolean, what: string) => { if (!ok) bad++; console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`); };
const mined = async (hash: Hex, what: string) => {
  const r = await pub.waitForTransactionReceipt({ hash });
  if (r.status !== 'success') throw new Error(`${what} reverted`);
  return r;
};
const balance = (token: Hex, who: Hex) => (token === NATIVE ? pub.getBalance({ address: who }) : pub.readContract({ abi: erc20Abi, address: token, functionName: 'balanceOf', args: [who] }));
const A = <F extends 'earned' | 'broughtBy'>(fn: F, a: Hex, b: Hex) => pub.readContract({ abi: affiliateAbi, address: d.affiliate, functionName: fn, args: [a, b] } as never) as Promise<unknown> as Promise<F extends 'earned' ? bigint : Hex>;
const fees = (coin: Hex) => pub.readContract({ abi: hookAbi, address: d.hook, functionName: 'creatorFees', args: [coin] });

const start = await rpc('evm_snapshot');
const head = Number(await pub.getBlockNumber({ cacheTime: 0 }));
if (LIVE) {
  const art = JSON.parse(readFileSync(join(root, 'contracts', 'out', 'CaissonAffiliate.sol', 'CaissonAffiliate.json'), 'utf8')) as { abi: Abi; bytecode: { object: Hex } };
  const r = await mined(await (await fresh()).deployContract({ abi: art.abi, bytecode: art.bytecode.object, args: [d.launcher, d.hook, XL.universalRouter] }), 'deploy');
  d.affiliate = r.contractAddress!;
  console.log(`beside the live contracts: launcher ${d.launcher}, hook ${d.hook} (deploy gas ${r.gasUsed})`);
}
const dividendAbi = parseAbi(['function dividendOf(address) view returns (uint256)']);
const pTo = parseAbiParameters('address, address, uint256'), pV4 = parseAbiParameters('bytes, bytes[]'), pSettle = parseAbiParameters('address, uint256, bool');
const US = '0x0000000000000000000000000000000000000001' as Hex; // the router's name for "whoever calls", here the affiliate contract

const coins = ((await (await fetch(COINS)).json()) as Coin[]).filter((x) => x.affiliateBps === 0 || LIVE);
const kinds = [['native', false], ['native', true], ['stable', false], ['stable', true], ['stock', false], ['stock', true], ['meme', false], ['meme', true]] as const;
for (const [kind, dividend] of kinds) {
  let c: Coin | undefined;
  for (const x of coins) {
    if (x.quoteKind !== kind || x.holderBps > 0 !== dividend || x.holderBps + x.burnBps >= 10_000) continue;
    if (LIVE && !(await pub.getCode({ address: x.address }))) continue; // launched after the fork was taken
    c = x;
    break;
  }
  if (!c) { console.log(`--   no ${dividend ? 'dividend ' : ''}coin priced in ${kind} here`); continue; }
  console.log(`\n$${c.symbol} ${c.address}: priced in ${c.quoteSymbol}${dividend ? ', pays holders' : ''}`);
  const coin = c.address;
  const [trader, friend] = [await fresh(), await fresh()];
  const me = trader.account.address, aff = friend.account.address;

  // the creator opens the offer (30%): two transactions
  const creator = await pub.readContract({ abi: launcherAbi, address: d.launcher, functionName: 'creatorOf', args: [coin] });
  await rpc('anvil_impersonateAccount', [creator]);
  await rpc('anvil_setBalance', [creator, '0x56bc75e2d63100000']);
  const boss = createWalletClient({ chain, account: creator, transport: http(RPC) });
  await mined(await boss.writeContract({ abi: affiliateAbi, address: d.affiliate, functionName: 'open', args: [coin, 3000] }), 'open');
  await mined(await boss.writeContract({ abi: launcherAbi, address: d.launcher, functionName: 'setCreator', args: [coin, d.affiliate] }), 'hand over');

  const deadline = BigInt(Number((await pub.getBlock()).timestamp) + 36_000);
  /** One trade through the affiliate contract, compared with the same trade made directly. */
  const run = async (side: 'buy' | 'sell', route: Hop[], amountIn: bigint, name: string, link: Hex) => {
    const isBuy = side === 'buy';
    const input = isBuy ? route[0]!.from : coin, output = isBuy ? coin : route.at(-1)!.to;
    const [pay, get] = [input, output].map((x) => (x.toLowerCase() === '0xe538905cf8410324e03a5a23c1c177a474d59b2b' ? NATIVE : x)) as [Hex, Hex];
    const quoted = await quoteRoute(pub as never, route, amountIn, side, NO_TAX, 0);
    const args = { side, route, money: isBuy ? pay : get, amountIn, minOut: (quoted * 99n) / 100n, feeTo: d.hook, feeBps: 0 } as const;
    const gain = async (send: (w: W) => Promise<Hex>, spender: Hex) => {
      if (pay !== NATIVE) await mined(await trader.writeContract({ abi: erc20Abi, address: pay, functionName: 'approve', args: [spender, amountIn] }), 'approve');
      if (spender === XL.permit2 && pay !== NATIVE) await mined(await trader.writeContract({ abi: permit2Abi, address: XL.permit2 as Hex, functionName: 'approve', args: [pay, XL.universalRouter as Hex, amountIn, Number(deadline)] }), 'permit2');
      const [b0, f0] = [await balance(get, me), await fees(coin)];
      const r = await mined(await send(trader), name);
      const gas = get === NATIVE ? r.gasUsed * r.effectiveGasPrice : 0n;
      return { got: (await balance(get, me)) - b0 + gas, tax: (await fees(coin)) - f0, gas: r.gasUsed };
    };
    const snap = await rpc('evm_snapshot');
    const direct = await gain((w) => { const t = buildTrade({ ...args, deadline }); return w.sendTransaction({ to: t.to, data: t.data, value: t.value }); }, XL.permit2 as Hex);
    await rpc('evm_revert', [snap]);
    const e0 = await A('earned', coin, aff);
    const shared = await gain((w) => { const t = buildShared({ ...args, deadline, affiliate: d.affiliate, coin, link, trader: me }); return w.sendTransaction({ to: t.to, data: t.data, value: t.value }); }, d.affiliate);
    const part = (await A('earned', coin, aff)) - e0;
    say(shared.got === direct.got && shared.got > 0n, `${c.quoteSymbol} ${name}: the trader gets exactly the same as directly (gas ${direct.gas} -> ${shared.gas})`);
    say(shared.tax === direct.tax && part === (shared.tax * 3000n) / 10_000n && part > 0n, `${c.quoteSymbol} ${name}: the affiliate gets exactly 30% of the creator tax`);
    if (isBuy && pay === NATIVE && kind === 'native') {
      const shown = affiliateCut(c, 3000, Number(amountIn) / 1e18), real = Number(part) / 1e18;
      say(Math.abs(shown / real - 1) < 1e-6, `${c.quoteSymbol} ${name}: the amount the page shows (${shown}) is the amount paid`);
    }
    for (const [t, n] of [[coin, 'coins'], [pay, 'input'], [get, 'output']] as const) {
      if ((await balance(t, XL.universalRouter as Hex)) > 1000n && t !== NATIVE) say(false, `${c.quoteSymbol} ${name}: ${n} left in the router`);
    }
    say((await balance(coin, d.affiliate)) === 0n && (await pub.getBalance({ address: d.affiliate })) === 0n, `${c.quoteSymbol} ${name}: nothing left in the affiliate contract`);
    if (dividend) for (const [who, n] of [[XL.universalRouter as Hex, 'router'], [d.affiliate, 'affiliate contract']] as const) {
      say((await pub.readContract({ abi: dividendAbi, address: coin, functionName: 'dividendOf', args: [who] })) === 0n, `${c.quoteSymbol} ${name}: no dividend went to the ${n}`);
    }
  };

  const zap = okbRoute(coin, c.quote, d.hook);
  await run('buy', zap, parseEther('0.4'), 'buy with OKB', aff);
  say((await A('broughtBy', coin, me)).toLowerCase() === aff.toLowerCase(), `${c.quoteSymbol}: the trader is tied to the link`);
  const held = await balance(coin, me);
  await run('sell', reversed(zap), held / 3n, 'sell for OKB', NATIVE);
  if (kind !== 'native') {
    await run('sell', reversed(ownRoute(coin, c.quote, d.hook)), held / 3n, `sell for ${c.quoteSymbol}`, NATIVE);
    await run('buy', ownRoute(coin, c.quote, d.hook), (await balance(c.quote, me)) / 2n, `buy with ${c.quoteSymbol}`, creator);
  }

  // money out: the affiliate claims, the creator closes and gets the rest and the role back
  const q = c.quote.toLowerCase() === NATIVE ? NATIVE : c.quote;
  const owed = await A('earned', coin, aff), all = await fees(coin);

  // somebody tries to take the money that waits in the contract
  const waiting = await rpc('evm_snapshot');
  await mined(await boss.writeContract({ abi: affiliateAbi, address: d.affiliate, functionName: 'withdraw', args: [coin] }), 'withdraw');
  const pot = await balance(q, d.affiliate);
  say(pot === owed && pot > 0n, `${c.quoteSymbol}: after the creator withdrew, the contract holds exactly what the affiliates are owed`);
  const thief = await fresh(), him = thief.account.address;
  const settle = (fromUs: boolean) => encodeAbiParameters(pV4, ['0x0b0e', [encodeAbiParameters(pSettle, [q, pot, fromUs]), encodeAbiParameters(pTo, [q, him, pot])]]);
  const tricks: [string, Hex, Hex[], bigint][] = [
    ['send it with the router', '0x05', [encodeAbiParameters(pTo, [q, him, pot])], 0n],
    ['pull it with Permit2', '0x02', [encodeAbiParameters(parseAbiParameters('address, address, uint160'), [q, him, pot])], 0n],
    ['pay a swap with it', '0x10', [settle(true)], 0n],
    ['leave OKB here on purpose', '0x04', [encodeAbiParameters(pTo, [NATIVE, US, 0n])], 1000n],
  ];
  for (const [what, commands, inputs, value] of tricks) {
    const ok = await pub.simulateContract({ account: him, abi: affiliateAbi, address: d.affiliate, functionName: 'trade', args: [coin, him, NATIVE, value, commands, inputs, deadline], value }).then(() => '', why);
    say(ok !== '', `${c.quoteSymbol}: nobody can ${what} (${ok})`);
  }
  for (const fn of ['withdraw', 'close', 'setShare'] as const) {
    const ok = await pub.simulateContract({ account: him, abi: affiliateAbi, address: d.affiliate, functionName: fn, args: fn === 'setShare' ? [coin, 1000] : [coin] } as never).then(() => true, () => false);
    say(!ok, `${c.quoteSymbol}: a stranger cannot ${fn}`);
  }
  const t0 = await balance(q, him);
  const rc = await mined(await thief.writeContract({ abi: affiliateAbi, address: d.affiliate, functionName: 'claim', args: [[coin, coin]] }), 'claim of nothing');
  say((await balance(q, him)) + (q === NATIVE ? rc.gasUsed * rc.effectiveGasPrice : 0n) === t0 && (await balance(q, d.affiliate)) === pot, `${c.quoteSymbol}: a stranger's claim pays nothing`);
  await rpc('evm_revert', [waiting]);

  const [a0, o0] = [await balance(q, aff), await balance(q, creator)];
  const r1 = await mined(await friend.writeContract({ abi: affiliateAbi, address: d.affiliate, functionName: 'claim', args: [[coin]] }), 'claim');
  const r2 = await mined(await boss.writeContract({ abi: affiliateAbi, address: d.affiliate, functionName: 'close', args: [coin] }), 'close');
  const gas = (r: typeof r1) => (q === NATIVE ? r.gasUsed * r.effectiveGasPrice : 0n);
  say((await balance(q, aff)) - a0 + gas(r1) === owed, `${c.quoteSymbol}: the affiliate is paid in full`);
  say((await balance(q, creator)) - o0 + gas(r2) === all - owed, `${c.quoteSymbol}: the creator gets all the rest`);
  say((await pub.readContract({ abi: launcherAbi, address: d.launcher, functionName: 'creatorOf', args: [coin] })) === creator, `${c.quoteSymbol}: the creator has the role back`);
  say((await balance(q, d.affiliate)) === 0n, `${c.quoteSymbol}: the contract is empty`);
  await rpc('anvil_stopImpersonatingAccount', [creator]);
}

// the page's rule for when a trade goes through the contract
const o = { open: true, owner: '0xA1', trader: '0xB2', tied: null, link: '0xC3', isBuy: true };
say(earnerOf(o) === '0xC3' && !earnerOf({ ...o, isBuy: false }) && !earnerOf({ ...o, open: false }) && !earnerOf({ ...o, link: '0xb2' }) && !earnerOf({ ...o, link: '0xa1' }) && earnerOf({ ...o, tied: '0xD4', isBuy: false }) === '0xD4' && !earnerOf({ ...o, tied: '0xA1' }), 'who earns: same rules as the contract');
await rpc('evm_revert', [start]);
say(Number(await pub.getBlockNumber({ cacheTime: 0 })) <= head, 'the fork is back where it was');
console.log(bad ? `${bad} FAILED` : 'all good');
process.exit(bad ? 1 : 0);
