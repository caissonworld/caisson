/**
 * LOCAL FORK ONLY. Deploys CaissonAffiliate next to the fork's launch contracts and adds its address to
 * contracts/deployments/fork.json. Run after `bash scripts/fork.sh deploy` (which calls this).
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createPublicClient, createWalletClient, defineChain, http, type Abi, type Hex } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { XL } from '../web/src/lib/app/chain';

const RPC = process.env.CAISSON_FORK_RPC || 'http://127.0.0.1:8546';
if (!/^http:\/\/(127\.0\.0\.1|localhost):/.test(RPC)) throw new Error('fork-affiliate only runs against a local anvil');
const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const file = join(root, 'contracts', 'deployments', 'fork.json');
const d = JSON.parse(readFileSync(file, 'utf8')) as Record<string, unknown>;
const art = JSON.parse(readFileSync(join(root, 'contracts', 'out', 'CaissonAffiliate.sol', 'CaissonAffiliate.json'), 'utf8')) as { abi: Abi; bytecode: { object: Hex } };

const chain = defineChain({ id: 196, name: 'X Layer fork', nativeCurrency: { name: 'OKB', symbol: 'OKB', decimals: 18 }, rpcUrls: { default: { http: [RPC] } } });
const pub = createPublicClient({ chain, transport: http(RPC), pollingInterval: 100 });
// anvil's well-known test key #0 (public, never holds real value)
const account = privateKeyToAccount('0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80');
const wallet = createWalletClient({ chain, account, transport: http(RPC) });
// keep the chain clock where the fork is, as `fork.sh deploy` does
const last = await pub.getBlock();
await pub.request({ method: 'evm_setNextBlockTimestamp', params: [Number(last.timestamp) + 2] } as never);
const hash = await wallet.deployContract({ abi: art.abi, bytecode: art.bytecode.object, args: [d.launcher, d.hook, XL.universalRouter] });
const r = await pub.waitForTransactionReceipt({ hash });
if (r.status !== 'success' || !r.contractAddress) throw new Error('deploy failed');
writeFileSync(file, JSON.stringify({ ...d, affiliate: r.contractAddress, affiliateBlock: Number(r.blockNumber) }, null, 2) + '\n');
console.log('CaissonAffiliate', r.contractAddress, 'gas', r.gasUsed.toString());
