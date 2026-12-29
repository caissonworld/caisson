// Buys and sells real X Layer tokens on the local fork with the same code the website uses (web/src/lib/app/market.ts).
// Checks: the wallet receives what was quoted, and the treasury receives exactly 0.5%. Fork only (unlocked test accounts).
import { createPublicClient, createWalletClient, http, maxUint256, parseAbi, type Hex } from "viem";
import { MX, NO_TAX, bestRoute, buildTrade, probeToken, reversed, routesFor, type MarketPool } from "../web/src/lib/app/market.ts";
import { NATIVE, XL } from "../web/src/lib/app/chain.ts";

const RPC = "http://127.0.0.1:8546";
const chain = { id: 196, name: "fork", nativeCurrency: { name: "OKB", symbol: "OKB", decimals: 18 }, rpcUrls: { default: { http: [RPC] } } } as const;
const pub = createPublicClient({ chain, transport: http(RPC, { timeout: 60_000 }) });
const erc = parseAbi(["function balanceOf(address) view returns (uint256)", "function approve(address,uint256) returns (bool)", "function decimals() view returns (uint8)"]);
const p2 = parseAbi(["function approve(address token, address spender, uint160 amount, uint48 expiration)"]);
const posm = parseAbi(["function poolKeys(bytes25) view returns (address,address,uint24,int24,address)"]);
const poolAbi = parseAbi(["function token0() view returns (address)", "function token1() view returns (address)", "function fee() view returns (uint24)"]);
// Unlocked anvil test accounts, one per process so parts can run side by side: npx tsx scripts/market-test.ts v2 0
const slot = Number(process.argv[3] ?? 0);
const me = (["0x14dC79964da2C08b23698B3D3cc7Ca32193d9955", "0x23618e81E3f5cdF7f54C3d65f7FBc0aBf5B21E8f", "0xa0Ee7A142d267C1f36714E4a8F75612F20a79720"] as Hex[])[slot]!;
const feeTo = `0x${"fee05050".padStart(39, "0")}${slot}` as Hex;
const wal = createWalletClient({ chain, transport: http(RPC, { timeout: 60_000 }), account: me });

const load = async (v: 2 | 3 | 4, address: string): Promise<MarketPool> => {
  if (v === 4) {
    const [t0, t1, fee, tickSpacing, hooks] = await pub.readContract({ abi: posm, address: MX.positionManager as Hex, functionName: "poolKeys", args: [address.slice(0, 52) as Hex] });
    return { v, address, t0, t1, fee, tickSpacing, hooks, reserveUsd: 0 };
  }
  const r = (functionName: "token0" | "token1") => pub.readContract({ abi: poolAbi, address: address as Hex, functionName });
  return { v, address, t0: await r("token0"), t1: await r("token1"), fee: v === 3 ? await pub.readContract({ abi: poolAbi, address: address as Hex, functionName: "fee" }) : 3000, tickSpacing: 0, hooks: NATIVE as Hex, reserveUsd: 0 };
};
const bal = (t: Hex, who: Hex) => (t === NATIVE ? pub.getBalance({ address: who }) : pub.readContract({ abi: erc, address: t, functionName: "balanceOf", args: [who] }));
const send = async (tx: { to: Hex; data: Hex; value: bigint }) => {
  const hash = await wal.sendTransaction({ ...tx, gas: 3_000_000n });
  const r = await pub.waitForTransactionReceipt({ hash });
  if (r.status !== "success") throw new Error("reverted");
  return r.gasUsed * r.effectiveGasPrice;
};
const deadline = () => BigInt(Math.floor(Date.now() / 1000) + 86400 * 30);

const CASES: [string, Hex, 2 | 3 | 4, string][] = [
  ["OK (v2/WOKB)", "0xe047241d241b318e95d4db9e74a077bf2b23f204", 2, "0x10742ae1028e876a1c5cdd45f21d6612fb5e8c24"],
  ["Patience (v2/WOKB)", "0xab474f6d5b584f09f4d0c049e7f65acecd8ff204", 2, "0xfca235d9c3f12a45c6571d71d5251d53348be6e4"],
  ["wQQQx (v3/USDC)", "0x4c1ae29c159838fc1b224636e28e086eb69101f7", 3, "0x2bd90724ffc80ba22ec7af8cfd2b4b51ff395b04"],
  ["xETH (v3/USDG)", "0xe7b000003a45145decf8a28fc755ad5ec5ea025a", 3, "0x6e18cebfb9c5bbcf127b97a6dab026e941fff6d5"],
  ["xBTC (v3/USDG)", "0xb7c00000bcdeef966b20b3d884b98e64d2b06b4f", 3, "0x520f8c07a529ffb5230e76bcb8ea553d664e5b76"],
  ["Qurve (v4 hook/OKB)", "0x473f63daeb28dc6e987776f65e15f71f8669c444", 4, "0x8a1ada44a27e247f1f152010d1cc7f8ca7fd19ace84319b312a904d0422e7fcf"],
];
let bad = 0;
const near = (a: bigint, b: bigint, bps = 30n) => (a > b ? a - b : b - a) * 10_000n <= b * bps;
const line = (ok: boolean, s: string) => { if (!ok) bad++; console.log(`${ok ? "ok  " : "FAIL"} ${s}`); };

// some USDC to spend: buy it with OKB through the same code
{
  const pool = await load(3, "0x9f73888fb725a3409548bc8d2e42365ac063e148");
  const r = await bestRoute(pub, routesFor(NATIVE as Hex, MX.usdc as Hex, [pool]), 10n ** 18n, "buy", NO_TAX);
  await send(buildTrade({ side: "buy", route: r!.route, money: NATIVE as Hex, amountIn: 10n ** 18n, minOut: (r!.out * 99n) / 100n, feeTo, deadline: deadline() }));
}
const approve = async (t: Hex) => {
  await pub.waitForTransactionReceipt({ hash: await wal.writeContract({ abi: erc, address: t, functionName: "approve", args: [XL.permit2 as Hex, maxUint256] }) });
  await pub.waitForTransactionReceipt({ hash: await wal.writeContract({ abi: p2, address: XL.permit2 as Hex, functionName: "approve", args: [t, XL.universalRouter as Hex, 2n ** 160n - 1n, 2 ** 48 - 1] }) });
};
await approve(MX.usdc as Hex);

const only = process.argv[2];
for (const [name, token, v, address] of CASES) {
  if (only && !name.toLowerCase().includes(only.toLowerCase())) continue;
  try {
    const pool = await load(v, address);
    const okbRoute = routesFor(NATIVE as Hex, token, [pool])[0]!;
    const probe = await probeToken(pub, okbRoute, token);
    line(probe.canBuy && probe.canSell, `${name}: simulation buy ${probe.canBuy} sell ${probe.canSell} tax ${probe.buyBps}/${probe.sellBps} bps, ${okbRoute.length} hop(s)`);
    for (const money of [NATIVE, MX.usdc] as Hex[]) {
      const m = money === NATIVE ? "OKB" : "USDC";
      const spend = money === NATIVE ? 10n ** 17n : 10n ** 7n;
      const b = await bestRoute(pub, routesFor(money, token, [pool]), spend, "buy", probe);
      if (!b) { line(false, `${name}: no ${m} route`); continue; }
      const [t0, f0] = [await bal(token, me), await bal(money, feeTo)];
      await send(buildTrade({ side: "buy", route: b.route, money, amountIn: spend, minOut: (b.out * 97n) / 100n, feeTo, deadline: deadline() }));
      const got = (await bal(token, me)) - t0, fee = (await bal(money, feeTo)) - f0;
      line(near(got, b.out) && fee === (spend * 50n) / 10_000n, `${name}: buy with ${m}, got ${got} of quoted ${b.out}, fee ${fee}`);
      await approve(token);
      const s = await bestRoute(pub, routesFor(money, token, [pool]).map(reversed), got, "sell", probe);
      if (!s) { line(false, `${name}: no sell route to ${m}`); continue; }
      const [m0, g0] = [await bal(money, me), await bal(money, feeTo)];
      const gas = await send(buildTrade({ side: "sell", route: s.route, money, amountIn: got, minOut: (s.out * 97n) / 100n, feeTo, deadline: deadline() }));
      const back = (await bal(money, me)) - m0 + (money === NATIVE ? gas : 0n), sfee = (await bal(money, feeTo)) - g0;
      line(near(back, s.out) && near(sfee, ((back + sfee) * 50n) / 10_000n, 5n), `${name}: sell for ${m}, got ${back} of quoted ${s.out}, fee ${sfee}`);
    }
  } catch (e) {
    line(false, `${name}: ${(e as Error).message.split("\n").slice(0, 3).join(" ")}`);
  }
}
const left = await Promise.all([NATIVE, MX.wokb, MX.usdc].map((t) => bal(t as Hex, XL.universalRouter as Hex)));
console.log("left in the router (OKB, WOKB, USDC):", left.join(" "));
console.log(bad ? `${bad} FAILED` : "all good");
process.exit(bad ? 1 : 0);
