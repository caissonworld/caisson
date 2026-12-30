<p align="center">
  <img src="web/public/assets/logos/caisson-mark.svg" alt="CAISSON" width="132" />
</p>

<h1 align="center">CAISSON</h1>

<p align="center">
  Launch a coin on X Layer in one confirmation. Every trade pays the creator.
  <br />
  <a href="https://caisson.world"><b>caisson.world</b></a> · <a href="https://caisson.world/app">Open the app</a> · <a href="https://x.com/caissonone">X</a>
</p>

---

CAISSON is a coin launchpad and trading app on [X Layer](https://www.okx.com/xlayer) (chain 196, gas in OKB).
Every coin goes straight onto a Uniswap v4 pool with its liquidity locked forever. A small trade tax, set by the
creator and fixed at launch, is collected by a Uniswap v4 hook in the asset the coin is priced in and split between the creator, the
holders (dividend coins), buyback-and-burn and the platform.

## What is in the app

| Page | What it does |
| --- | --- |
| **Launch** | One transaction: deploys the coin, opens the Uniswap v4 pool, locks the liquidity, optional creator first buy |
| **Board** | Trending, new, top and dividend coins, live trades, the Spotlight row |
| **Trade** | Every Uniswap token on X Layer (v2, v3 and v4 pools) with a 24-hour price line, charts and a swap panel |
| **Scan** | Reads a token's contract and pool on chain before you buy |
| **Creators** | Creator Hub: claim tax, see your coins and holders |
| **Boost** | Paid Spotlight slots (three at a time, queued automatically) |
| **Terms** | The live launch terms, read from the contracts |

## Launch terms

- Pair in **OKB**, **USDC** or a **tokenised stock**, starting market cap $3K or $5K.
- Stock pairs: NVIDIA, SpaceX, Tesla, Apple, Microsoft, Meta, GameStop, S&P 500, Nasdaq 100, Tencent, Xiaomi and Pop
  Mart (wrapped xStocks). Buyers can still pay with OKB: one transaction swaps it into the stock token and buys the coin.
  Stock tokens are issued by a third party, not by CAISSON; the issuer decides who may hold them and can pause or freeze
  them. [`shared/quotes.ts`](shared/quotes.ts) has the token and pool addresses; the launcher contract decides which
  pairs are open.
- Trade tax **1–5%**, chosen by the creator and fixed forever at launch. Paid in the asset the
  coin is priced in, never in the coin.
- **Dividend coins** share part of the tax with holders.
- **Anti-sniper switch** (creator's choice): for the first 2 minutes one transaction can buy at most 1% of supply.
- Creator first buy, tax-free: up to 1 OKB ($3K start) or 1.8 OKB ($5K start), or about $85 / $153 in USDC or
  a stock token.
- Platform share starts at **0%**. It can never exceed 20% of the tax, increases take effect 48 hours after they are
  sent on chain, and a coin keeps the share it launched with.

## Contracts (X Layer mainnet)

| Contract | Address |
| --- | --- |
| CaissonLauncher | [`0x722962a27dE3292f89255bAdCd77D7B12EDce882`](https://www.oklink.com/xlayer/address/0x722962a27dE3292f89255bAdCd77D7B12EDce882) |
| CaissonHook (Uniswap v4) | [`0x6dA5d5284D61e8e417Dc323a6aDc78E3337BE0cC`](https://www.oklink.com/xlayer/address/0x6dA5d5284D61e8e417Dc323a6aDc78E3337BE0cC) |
| CaissonBoost | [`0x8B1DEdf9B90d8a28b8A7F5BE9feDA0D2C6aeb175`](https://www.oklink.com/xlayer/address/0x8B1DEdf9B90d8a28b8A7F5BE9feDA0D2C6aeb175) |
| CaissonTokenDeployer | [`0x26A0e207FAD15A2f89487CEEDaB91a7953bD0889`](https://www.oklink.com/xlayer/address/0x26A0e207FAD15A2f89487CEEDaB91a7953bD0889) |
| Uniswap v4 PoolManager | [`0x360E68faCcca8cA495c1B759Fd9EEe466db9FB32`](https://www.oklink.com/xlayer/address/0x360E68faCcca8cA495c1B759Fd9EEe466db9FB32) |

The full deployment record is in [`contracts/deployments/196.json`](contracts/deployments/196.json).
More about each contract: [`contracts/README.md`](contracts/README.md).

## Repository

```
contracts/   Solidity (Foundry): launcher, Uniswap v4 hook, tokens, boost, tests
indexer/     Ponder indexer for launches, trades, holders, claims and boosts
server/      Metadata and images, Scan, the X Layer market data (all Uniswap pools)
shared/      ABIs, deployments and helpers shared by the services
web/         Next.js 16 site and app (English and 中文)
scripts/     Local fork, example data, deploy page and checks
```

## Run it locally

Needs Node.js 22 and [Foundry](https://getfoundry.sh).

```bash
npm install && npm --prefix web install

# a local fork of X Layer with the contracts and example coins
bash scripts/fork.sh anvil      # keep running
bash scripts/fork.sh deploy
npm run server                  # :5620
bash scripts/fork.sh seed
npm run indexer                 # :5610
npm --prefix web run dev        # http://localhost:5600
```

Contract tests:

```bash
cd contracts && forge test
```

The fork uses anvil's public test accounts only. Never point the fork scripts at mainnet.

## Security

Please report security issues privately with GitHub's **Report a vulnerability** button (Security tab). See [SECURITY.md](SECURITY.md).

## License

[MIT](LICENSE)
