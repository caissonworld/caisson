import { readFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

/** X Layer mainnet facts (checked on chain 2026-12-28). */
export const XLAYER = {
  chainId: 196,
  rpc: 'https://rpc.xlayer.tech',
  poolManager: '0x360E68faCcca8cA495c1B759Fd9EEe466db9FB32',
  stateView: '0x76fd297e2d437cd7f76d50f01afe6160f86e9990',
  multicall3: '0xcA11bde05977b3631167028862bE2a173976CA11',
  usdc: '0xB6CEceAB302E2E4948951eE7843FC24E92933061',
  wokb: '0xe538905cf8410324e03A5A23C1c177a474D59b2b',
  /** Uniswap v3 USDC/WOKB 0.05% (token0 = USDC): the deepest OKB/USD pool, used for the OKB price. */
  okbUsdPool: '0x9f73888Fb725A3409548BC8d2e42365AC063E148',
} as const;

export const NATIVE = '0x0000000000000000000000000000000000000000' as const;
export const BURN = '0x000000000000000000000000000000000000dEaD' as const;

/** fork = local anvil fork of X Layer (contracts deployed by scripts/fork-deploy); xlayer = mainnet. */
export type NetworkName = 'fork' | 'xlayer';

export type Deployment = {
  chainId: number;
  startBlock: number;
  poolManager: `0x${string}`;
  usdc: `0x${string}`;
  launcher: `0x${string}`;
  tokenDeployer: `0x${string}`;
  hook: `0x${string}`;
  boost: `0x${string}`;
  /** CaissonAffiliate, deployed after the rest. Missing = the affiliate feature is off everywhere. */
  affiliate?: `0x${string}`;
  affiliateBlock?: number;
  owner: `0x${string}`;
  treasury: `0x${string}`;
  keeper: `0x${string}`;
};

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

export function networkName(): NetworkName {
  const n = process.env.CAISSON_NETWORK || 'fork';
  if (n !== 'fork' && n !== 'xlayer') throw new Error(`CAISSON_NETWORK must be fork or xlayer, got ${n}`);
  return n;
}

export const FORK_RPC = 'http://127.0.0.1:8546';

/**
 * Keyless public RPCs of X Layer. Measured 2026-12-29: the two official ones refuse above about 5 requests a second
 * per address, dRPC kept up with 12; all of them serve logs 100 blocks at a time.
 */
export const PUBLIC_RPCS = [XLAYER.rpc, 'https://xlayer.drpc.org', 'https://xlayerrpc.okx.com'];

/** CAISSON_RPC: one URL, or several separated by commas (tried in that order). */
export function rpcsFor(net: NetworkName): string[] {
  const own = (process.env.CAISSON_RPC || '').split(',').map((s) => s.trim()).filter(Boolean);
  return own.length ? own : net === 'fork' ? [FORK_RPC] : PUBLIC_RPCS;
}
export const rpcFor = (net: NetworkName): string => rpcsFor(net)[0]!;

/** Addresses written by contracts/script/DeployCaisson.s.sol (fork: deployments/fork.json, mainnet: 196.json). */
export function getDeployment(net: NetworkName): Deployment {
  const file = join(root, 'contracts', 'deployments', net === 'xlayer' ? '196.json' : 'fork.json');
  if (!existsSync(file)) throw new Error(`no deployment file ${file}: deploy first`);
  const d = JSON.parse(readFileSync(file, 'utf8'));
  return { ...d, startBlock: Number(d.startBlock), chainId: Number(d.chainId) } as Deployment;
}
