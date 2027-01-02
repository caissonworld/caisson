import { createConfig, factory } from 'ponder';
import { getAbiItem } from 'viem';
import { caissonAffiliateAbi, caissonBoostAbi, caissonHookAbi, caissonLauncherAbi, caissonTokenAbi } from '../shared/abi';
import { BURN, getDeployment, networkName, rpcsFor } from '../shared/deployments';

// CAISSON_NETWORK=fork (default: local anvil fork of X Layer) | xlayer (mainnet, once deployed).
// CAISSON_RPC overrides the RPCs (comma-separated). Without it, mainnet runs on several free public ones.
const net = networkName();
const d = getDeployment(net);

export default createConfig({
  chains: {
    xlayer: {
      id: 196,
      rpc: rpcsFor(net),
      cacheRpcRequests: net !== 'fork',
      // every free X Layer RPC serves logs 100 blocks at a time; a paid one may allow more (CAISSON_LOG_RANGE)
      ...(rpcsFor(net)[0]!.includes('127.0.0.1') ? {} : { ethGetLogsBlockRange: Number(process.env.CAISSON_LOG_RANGE || 100) }),
    },
  },
  contracts: {
    CaissonLauncher: { chain: 'xlayer', abi: caissonLauncherAbi, address: d.launcher, startBlock: d.startBlock },
    CaissonHook: { chain: 'xlayer', abi: caissonHookAbi, address: d.hook, startBlock: d.startBlock },
    CaissonBoost: { chain: 'xlayer', abi: caissonBoostAbi, address: d.boost, startBlock: d.startBlock },
    // Not deployed yet on this network: listen to the burn address, which never emits these events.
    CaissonAffiliate: { chain: 'xlayer', abi: caissonAffiliateAbi, address: d.affiliate ?? BURN, startBlock: Number(d.affiliateBlock ?? d.startBlock) },
    // Every coin (standard and dividend share the ERC-20 Transfer event), for balances, holders and portfolios.
    CaissonCoin: {
      chain: 'xlayer',
      abi: caissonTokenAbi,
      address: factory({
        address: d.launcher,
        event: getAbiItem({ abi: caissonLauncherAbi, name: 'Launched' }),
        parameter: 'token',
      }),
      startBlock: d.startBlock,
    },
  },
});
