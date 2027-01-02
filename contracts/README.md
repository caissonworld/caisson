# CAISSON contracts

Solidity 0.8.26, built with Foundry (`via_ir`, EVM version `cancun` for Uniswap v4's transient storage).

| File | What it is for |
| --- | --- |
| [`CaissonLauncher.sol`](src/CaissonLauncher.sol) | Creates a coin, opens its pool, adds the full supply and makes the tax-free first buy, all in `launch`. Owns the liquidity positions and has no function to withdraw them. Keeps the launch terms |
| [`CaissonHook.sol`](src/CaissonHook.sol) | The Uniswap v4 hook: collects the tax in the asset the coin is priced in, splits it, applies the anti-sniper limit, pays claims and runs buyback-and-burn |
| [`CaissonToken.sol`](src/CaissonToken.sol) | Standard coin. A plain ERC-20 with a fixed supply and no owner |
| [`CaissonDividendToken.sol`](src/CaissonDividendToken.sol) | Dividend coin. The same, with a ledger of what every holder has earned |
| [`CaissonTokenDeployer.sol`](src/CaissonTokenDeployer.sol) | Carries the bytecode of both coins, so the launcher fits the size limit |
| [`CaissonBoost.sol`](src/CaissonBoost.sol) | Sells Spotlight time: three places and a queue |
| [`CaissonAffiliate.sol`](src/CaissonAffiliate.sol) | Shares 10 to 50% of a coin's creator tax with whoever brings traders. Holds the coin's creator role while an offer is open. No owner, no fee |
| [`libraries/CaissonTax.sol`](src/libraries/CaissonTax.sol) | Tax and split arithmetic |
| [`lens/TradeProbe.sol`](src/lens/TradeProbe.sol) | Read-only helper that simulates a buy and a sell for the app |

Addresses: [`deployments/196.json`](deployments/196.json).

## Who can change what

| Action | Launcher owner | Coin creator | Nobody |
| --- | :---: | :---: | :---: |
| Open or close a pair, set opening amounts for new launches | ✓ | | |
| Pause new launches | ✓ | | |
| CAISSON's share for new launches: at most 20% of the tax, increases after 48 hours | ✓ | | |
| Boost prices, treasury and keeper address | ✓ | | |
| Claim the creator's tax, or hand the creator role to another address | | ✓ | |
| Open, change or close a coin's affiliate | | ✓ | |
| A launched coin's tax, split, supply or anti-sniper rule | | | ✓ |
| Withdraw the liquidity | | | ✓ |
| Stop trading | | | ✓ |

## Design choices

- **Tax as claims.** The hook books the tax as ERC-6909 balances inside the PoolManager. Nothing is transferred during a
  swap, so the tax can never be the reason a trade fails.
- **Limits per transaction.** The anti-sniper switch adds up all swaps in a transaction with transient storage. It does
  not stop someone who sends several transactions.
- **Keeper-only buybacks.** An open buyback could be sandwiched for the whole reserve in one transaction.
- **Affiliate shares are measured.** The affiliate contract reads the creator's tax before and after a trade and shares that
  difference. It does not calculate the tax itself, so the two can never disagree.
- **Dividends from 1,000 coins.** Smaller balances do not earn, which keeps the ledger meaningful and cheap.
- **Only hook pools are taxed.** A pool opened elsewhere for the same coin trades without the tax. That holds for any
  launchpad that keeps its tax in a hook.

## Build and test

```bash
forge build
forge test --no-match-path "test/fork/*"
XLAYER_RPC=https://rpc.xlayer.tech forge test --match-path "test/fork/*"    # on a fork of mainnet
```

`npm ci && npm run deploy:check` in the root folder compares this build with mainnet and simulates launches. It only reads.

## Deploy

[`script/DeployCaisson.s.sol`](script/DeployCaisson.s.sol) deploys everything. On chain 196 it stops unless `CAISSON_OWNER`
and `CAISSON_TREASURY` are set.
