// LOCAL FORK ONLY. anvil's public test keys, so every flow can be signed in the browser without a real wallet.
// Loaded with a dynamic import only when the server says the network is "fork"; never part of a mainnet page.
import type { Hex } from "./chain";

export const DEV_WALLETS: { id: string; name: string; note: string; key: Hex }[] = [
  { id: "dev-a", name: "Test wallet A", note: "anvil #0 · admin", key: "0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80" },
  { id: "dev-b", name: "Test wallet B", note: "anvil #1 · created KOI", key: "0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d" },
  { id: "dev-c", name: "Test wallet C", note: "anvil #6 · created TSURU", key: "0x92db14e403b83dfe3df233f83dfa3a0d7096f21ca9b0d6d6b8d88b2b4ec1564e" },
];
