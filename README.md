<p align="center">
  <a href="https://caisson.world"><img src="docs/images/banner.jpg" alt="CAISSON. Launch a coin on X Layer. Every trade pays you." width="100%" /></a>
</p>

<p align="center">
  <a href="https://caisson.world"><b>caisson.world</b></a> ·
  <a href="https://caisson.world/app">App</a> ·
  <a href="https://caisson.world/app/docs">Docs</a> ·
  <a href="https://caisson.world/app/terms">Live terms</a> ·
  <a href="https://x.com/caissonone">X</a>
</p>

<p align="center">
  <a href="https://github.com/caissonworld/caisson/actions/workflows/ci.yml"><img src="https://github.com/caissonworld/caisson/actions/workflows/ci.yml/badge.svg" alt="CI" /></a>
  <a href="https://github.com/caissonworld/caisson/actions/workflows/onchain.yml"><img src="https://github.com/caissonworld/caisson/actions/workflows/onchain.yml/badge.svg" alt="On-chain code" /></a>
  <a href="https://www.oklink.com/xlayer/address/0x722962a27dE3292f89255bAdCd77D7B12EDce882"><img src="https://img.shields.io/badge/X%20Layer-mainnet-17120F" alt="X Layer mainnet" /></a>
  <a href="contracts/foundry.toml"><img src="https://img.shields.io/badge/Solidity-0.8.26-4B5158" alt="Solidity 0.8.26" /></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-EE7328" alt="MIT license" /></a>
</p>

CAISSON is where a coin on [X Layer](https://www.okx.com/xlayer) gets launched, traded and checked. A launch is a single
transaction: the coin is created, its Uniswap v4 pool opens, and the full supply goes into liquidity that no one can take
out. From then on every buy and sell pays a small tax to the creator, in the asset the coin is priced in.

The code behind [caisson.world](https://caisson.world) lives here: contracts, indexer, server, keeper and web app.

**Contents:** [Launching](#launching) · [Pairs](#pairs) · [Where the tax goes](#where-the-tax-goes) ·
[Affiliates](#affiliates) · [Other networks](#paying-from-another-network) · [The app](#the-app) ·
[Contracts](#contracts-x-layer-mainnet) · [Code map](#code-map) · [Run it locally](#run-it-locally) · [Tests](#tests) · [Security](#security)

## Launching

<p align="center">
  <img src="docs/images/launch.jpg" alt="The launch form with a live preview of the coin and its terms" width="100%" />
</p>

The creator picks a few settings once. After that they belong to the contract and stay as they are.

| Setting | Choices |
| --- | --- |
| Priced in | OKB, USDC, one of 12 tokenised stocks or the meme coin 量子猫 |
| Opening market cap | About $3,000 or $5,000 (35 or 59 OKB) |
| Trade tax | 1, 2, 3, 4 or 5% of every buy and sell |
| Type | **Standard**: the tax goes to the creator. **Dividend**: the creator shares it with holders, with buyback-and-burn, or both |
| Anti-sniper | On or off. When on, one transaction can buy at most 1% of the supply during the first 2 minutes |
| First buy | Optional and free of tax, up to 1 OKB on the lower opening or 1.8 OKB on the higher one (about $85 or $153 in the other pairs) |

What nobody chooses, because the contracts have it built in:

- The supply is 1,000,000,000. There is no mint function.
- The liquidity position has no withdraw function, for the creator or for CAISSON.
- Launching has no fee. The wallet pays network gas, a fraction of a cent.
- New launches can be paused. Trading of a launched coin cannot.

## Pairs

<p align="center">
  <img src="docs/images/pairs.jpg" alt="The 12 tokenised stocks a coin can be priced in" width="100%" />
</p>

A coin priced in a stock pays its tax in that stock. Buyers do not need to own any: they can pay with OKB, and one
transaction swaps it to a stablecoin, to the stock and into the coin.

<details>
<summary><b>Stock tokens and addresses</b></summary>

<br />

| Stock | Token | Address |
| --- | --- | --- |
| NVIDIA | `wNVDAx` | [`0xa8ddb5cd96b5222afe198316e9a57caa642850d5`](https://www.oklink.com/xlayer/address/0xa8ddb5cd96b5222afe198316e9a57caa642850d5) |
| SpaceX | `wSPCXx` | [`0x8e2eed8b8b5e13ea7bf38e50d7821d2c57309072`](https://www.oklink.com/xlayer/address/0x8e2eed8b8b5e13ea7bf38e50d7821d2c57309072) |
| Tesla | `wTSLAx` | [`0xc3fdbe3a68ee5de461d30415a8165cf9aefe1171`](https://www.oklink.com/xlayer/address/0xc3fdbe3a68ee5de461d30415a8165cf9aefe1171) |
| Apple | `wAAPLx` | [`0x943bf64d566c32a2bcd41ac92fb63c111cc9de8f`](https://www.oklink.com/xlayer/address/0x943bf64d566c32a2bcd41ac92fb63c111cc9de8f) |
| Microsoft | `wMSFTx` | [`0x166fbe68274b6a47e025f4ba17388c539f1fa1d0`](https://www.oklink.com/xlayer/address/0x166fbe68274b6a47e025f4ba17388c539f1fa1d0) |
| Meta | `wMETAx` | [`0xe840946ffebcd66b7c4e95095effafadfa0d0e56`](https://www.oklink.com/xlayer/address/0xe840946ffebcd66b7c4e95095effafadfa0d0e56) |
| GameStop | `wGMEx` | [`0x459d3ae62b86cc6125e06260dddfd3afed24a877`](https://www.oklink.com/xlayer/address/0x459d3ae62b86cc6125e06260dddfd3afed24a877) |
| S&P 500 | `wSPYx` | [`0xe7e553cd128f0011777323a0b44a7b96ea1cb540`](https://www.oklink.com/xlayer/address/0xe7e553cd128f0011777323a0b44a7b96ea1cb540) |
| Nasdaq 100 | `wQQQx` | [`0x4c1ae29c159838fc1b224636e28e086eb69101f7`](https://www.oklink.com/xlayer/address/0x4c1ae29c159838fc1b224636e28e086eb69101f7) |
| Tencent | `wTCENTx` | [`0x41333df9e7639188bbfca5522dc4844398af9f9e`](https://www.oklink.com/xlayer/address/0x41333df9e7639188bbfca5522dc4844398af9f9e) |
| Xiaomi | `wXIAOx` | [`0x076cf393e701839fc7a5832d2c68aafa235682ae`](https://www.oklink.com/xlayer/address/0x076cf393e701839fc7a5832d2c68aafa235682ae) |
| Pop Mart | `wPOPMTx` | [`0x4ebf5fd25b02022afad96e2fa25da54a246fded0`](https://www.oklink.com/xlayer/address/0x4ebf5fd25b02022afad96e2fa25da54a246fded0) |

</details>

These are wrapped [xStocks](https://xstocks.fi). A third party issues them, decides who may hold them and can pause or
freeze them; CAISSON does not. The launcher decides which pairs are open, and the
[live terms](https://caisson.world/app/terms) show the current list.

A coin can also be priced in [量子猫](https://www.oklink.com/xlayer/address/0x1ec639bd0da5b45b63f2939fc9b9bf3c36aa98bb) (Quantum
Cat), a meme coin of X Layer. OKB works there too, in one transaction. Others made that coin, not CAISSON. Its price can
rise or fall fast, and the dollar price of a coin paired with it moves along.

## Where the tax goes

```mermaid
flowchart LR
  trade([A buy or a sell]) --> tax[Trade tax, 1 to 5%]
  tax --> ours[CAISSON's share, fixed at launch]
  tax --> rest[Everything else]
  rest --> creator[Creator]
  rest --> holders[Holders]
  rest --> burn[Buyback and burn]
```

The hook takes the tax inside the swap, always in the asset the coin is priced in, never in the coin. Creators and holders claim
theirs whenever they like.

CAISSON's own share is 0% for coins launched before 2 January 2027 (00:16:50 UTC), 15% of the tax for coins launched after that.
The contract caps it at 20% of the tax, makes any increase wait 48 hours in public, and never applies a new share to a
coin that already launched. The [live terms](https://caisson.world/app/terms) show the share right now and its history.

## Affiliates

A creator can let other people bring buyers and pay them for it, out of the creator's own tax.

1. In the Creator Center the creator opens the affiliate for a coin and sets a share between 10% and 50%. Coins that
   launched earlier can open one too.
2. Anyone who connects a wallet can copy their own link to that coin.
3. Whoever buys through the link is tied to the person who shared it, for that coin. From then on every buy and sell they
   make on caisson.world pays that person the share.

An example: a coin launched today with a 3% tax, a 20% share and a $100 trade. CAISSON keeps its 15% of the tax ($0.45), the person who
shared the link gets $0.51 and the creator $2.04. The trader pays the same $3 as without a link. CAISSON takes nothing from
the affiliate's part. Trades made in other apps pay the creator in full.

The creator can change the share or close the affiliate at any time. What was already earned stays claimable.
How it works inside: [Architecture](docs/architecture.md#affiliates).

## Paying from another network

A buyer does not need OKB first. On the page of any coin launched here they can pay with:

| From | With |
| --- | --- |
| Ethereum | ETH, USDC, USDT |
| Base | ETH, USDC |
| BNB Chain | BNB, USDT, USDC |
| Arbitrum | ETH, USDC, USDT |

[LI.FI](https://li.fi) brings the payment to X Layer, where it arrives as OKB in the buyer's own wallet. A second confirmation
buys the coin. In between, the buyer can stop and keep the OKB. CAISSON adds no fee; the crossing itself has a cost, shown
before anything is signed. How an offer is checked: [Architecture](docs/architecture.md#paying-from-another-network).

## The app

| Page | What it does |
| --- | --- |
| **Board** | What is moving now: trending, new, top and dividend coins, live trades and the Spotlight row |
| **Trade** | Every token with a Uniswap v2, v3 or v4 pool on X Layer, with charts and a swap ticket. Coins launched here have no extra fee; other tokens cost 0.5% |
| **Scan** | Reads a token's contract and pool from the chain, and says "unknown" when something cannot be proven |
| **Creator Center** | All of a creator's coins in one place: claim tax, open or close the affiliate, edit links and description, share, boost |
| **Affiliate** | Coins that share their tax, your links and what they earned |
| **Leaderboard** | The top creators, traders and affiliates of the last 24 hours, 7 days or 30 days |
| **Portfolio** | What a wallet holds and what it can claim |
| **Boost** | A Spotlight place for 1, 6 or 24 hours (0.1, 0.4 or 1 OKB). Three places, then a queue |
| **Terms** | The launch terms as the contracts state them right now, with their history |

Available in English and 中文.

## Contracts (X Layer mainnet)

Chain ID 196.

| Contract | Address |
| --- | --- |
| `CaissonLauncher` | [`0x722962a27dE3292f89255bAdCd77D7B12EDce882`](https://www.oklink.com/xlayer/address/0x722962a27dE3292f89255bAdCd77D7B12EDce882) |
| `CaissonHook` | [`0x6dA5d5284D61e8e417Dc323a6aDc78E3337BE0cC`](https://www.oklink.com/xlayer/address/0x6dA5d5284D61e8e417Dc323a6aDc78E3337BE0cC) |
| `CaissonBoost` | [`0x8B1DEdf9B90d8a28b8A7F5BE9feDA0D2C6aeb175`](https://www.oklink.com/xlayer/address/0x8B1DEdf9B90d8a28b8A7F5BE9feDA0D2C6aeb175) |
| `CaissonAffiliate` | [`0xBdb080D5f487ef6E3891539249A70C3C911CfF22`](https://www.oklink.com/xlayer/address/0xBdb080D5f487ef6E3891539249A70C3C911CfF22) |
| `CaissonTokenDeployer` | [`0x26A0e207FAD15A2f89487CEEDaB91a7953bD0889`](https://www.oklink.com/xlayer/address/0x26A0e207FAD15A2f89487CEEDaB91a7953bD0889) |
| Uniswap v4 `PoolManager` | [`0x360E68faCcca8cA495c1B759Fd9EEe466db9FB32`](https://www.oklink.com/xlayer/address/0x360E68faCcca8cA495c1B759Fd9EEe466db9FB32) |

**Check it yourself.** One command builds the source in this repository and compares the result with the code at those
addresses. It also simulates launches that should work and launches that should be refused. Nothing is sent, so no wallet
is involved.

```bash
npm ci
(cd contracts && forge build)
npm run deploy:check
```

The [On-chain code](https://github.com/caissonworld/caisson/actions/workflows/onchain.yml) workflow does this on GitHub.
How each contract works is described in [contracts/README.md](contracts/README.md).

## Code map

| Folder | Contents |
| --- | --- |
| [`contracts/`](contracts) | Launcher, Uniswap v4 hook, coins, Boost and affiliate in Solidity, with their Foundry tests |
| [`indexer/`](indexer) | Follows the contracts with Ponder and serves the read API |
| [`server/`](server) | Images and metadata, Scan, market data for all X Layer pools, the keeper |
| [`shared/`](shared) | ABIs, addresses, stock and meme pairs, and signing messages used by the services |
| [`web/`](web) | The website and app, built with Next.js 16 |
| [`scripts/`](scripts) | Local fork, example coins, checks |
| [`docs/`](docs) | [Architecture](docs/architecture.md) |

## Run it locally

Everything runs against a local copy of X Layer, so no real funds are needed. Install Node.js 22,
[Foundry](https://getfoundry.sh) and, on Windows, Git Bash.

```bash
git clone https://github.com/caissonworld/caisson.git
cd caisson
npm ci && npm --prefix web ci
```

Then, with one terminal for each command marked "stays open":

```bash
bash scripts/fork.sh anvil      # local X Layer on :8546          (stays open)
bash scripts/fork.sh deploy     # put the contracts on it
npm run server                  # images, Scan, market on :5620   (stays open)
bash scripts/fork.sh seed       # nine example coins with trades
npm run indexer                 # read API on :5610               (stays open)
npm --prefix web run dev        # http://localhost:5600           (stays open)
```

To try stock and meme pairs as well, run `npx tsx scripts/fork-seed.ts --stocks` after the seed.

The fork uses Foundry's public test accounts. Their keys are known to everyone, so never send anything of value to them.
All settings are explained in [.env.example](.env.example).

## Tests

```bash
cd contracts && forge test --no-match-path "test/fork/*"    # unit, fuzz and invariant tests
npm run typecheck                                           # server and indexer
npm --prefix web run build                                  # web app, types included
npx tsx scripts/stock-zap-test.ts                           # buy and sell every stock and meme pair with OKB (needs the fork)
npx tsx scripts/affiliate-test.mts                          # the affiliate on every kind of pair (needs the fork, the seed and the indexer)
npx tsx scripts/far-test.ts check                           # paying from another network: altered offers must be refused
```

## Security

Found a weakness? Use **Report a vulnerability** in the Security tab so it stays private until it is fixed. Details are in
[SECURITY.md](SECURITY.md).

Launching is open to everyone. A familiar name or logo does not show who made a coin, and any coin can go to zero. Compare
contract addresses, and treat nothing here as financial advice.

## License

[MIT](LICENSE). The typefaces, Archivo and JetBrains Mono, are under the SIL Open Font License. Third-party names and logos
in `web/public/assets/logos` belong to their owners and are not part of this license.
