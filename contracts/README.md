# CAISSON contracts

Solidity 0.8.26, Foundry, `via_ir`, EVM `cancun` (Uniswap v4 uses transient storage).

| Contract | Role |
| --- | --- |
| `CaissonLauncher` | Launch in one transaction. The full supply of 1,000,000,000 goes into a Uniswap v4 position that is **locked forever** (there is no function to remove it). Two starting market caps per pair (OKB 35 / 59, USDC 3,000 / 5,000, and about $3,000 / $5,000 for each tokenised stock the owner has allowed). Tax-free creator first buy, capped at 1 / 1.8 OKB. Platform share: starts at 0%, at most 20% of the tax, increases wait 48 hours, decreases are immediate, and each coin keeps the share it launched with. The admin can pause new launches but can never stop trading. |
| `CaissonHook` | Uniswap v4 hook. Takes the 1–5% tax (fixed at launch) in the asset the coin is priced in (OKB, USDC or a tokenised stock), never in the coin, and splits it between platform, holders, burn and creator. Anti-sniper switch: during the first 2 minutes one transaction may buy at most 1% of supply. Creator, holder and platform claims. Buyback-and-burn is run by the keeper only. |
| `CaissonToken` | Plain ERC-20: fixed supply, no owner, no mint, no transfer tax. |
| `CaissonDividendToken` | Same, plus a per-holder dividend ledger. The PoolManager, hook, launcher and burn address are excluded. |
| `CaissonTokenDeployer` | Holds the creation code of both token types so the launcher stays under the size limit. |
| `CaissonBoost` | Spotlight slots paid in OKB to the treasury. Three slots and an automatic queue. |
| `lens/TradeProbe` | View-only helper the app uses to simulate a buy and sell before a trade. |

Design notes:

- **Buyback-and-burn is keeper-only.** If anyone could trigger it, a trader could buy just before and sell just after
  in the same transaction and take the burn reserve.
- **The anti-sniper limit counts per transaction**, including several swaps inside one transaction (tracked in
  transient storage).
- Other pools for the same coin (for example a Uniswap v2 pair) can be created by anyone and are not taxed. This is
  true for every launchpad whose tax lives in a hook.

## Test

```bash
forge test                                                      # unit, fuzz and invariant tests
XLAYER_RPC=https://rpc.xlayer.tech forge test --match-path "test/fork/*"   # against a fork of X Layer mainnet
```

## Deploy

`script/DeployCaisson.s.sol`. On chain 196 `CAISSON_OWNER` and `CAISSON_TREASURY` must be set. The mainnet result is
in `deployments/196.json`.
