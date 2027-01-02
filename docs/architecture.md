# Architecture

The rules of a coin live in contracts. Everything around them reads the chain, prepares transactions and draws the
screen. A user's transactions are always signed in the user's own wallet.

- [Overview](#overview)
- [Life of a launch](#life-of-a-launch)
- [Life of a trade](#life-of-a-trade)
- [Affiliates](#affiliates)
- [Stock and meme pairs](#stock-and-meme-pairs)
- [Buyback and burn](#buyback-and-burn)
- [Tokens launched elsewhere](#tokens-launched-elsewhere)
- [Images and metadata](#images-and-metadata)
- [HTTP API](#http-api)
- [Choosing a network](#choosing-a-network)

## Overview

```mermaid
flowchart TB
  wallet([Wallet])
  web["web :5600"]
  indexer["indexer :5610"]
  server["server :5620"]
  keeper[keeper]
  subgraph xlayer [X Layer]
    launcher[CaissonLauncher]
    hook[CaissonHook]
    pm[Uniswap v4 PoolManager]
    boost[CaissonBoost]
    affiliate[CaissonAffiliate]
    others[Other Uniswap pools]
  end
  web -->|prepares a transaction| wallet
  wallet -->|signs and sends| xlayer
  web --> indexer
  web --> server
  indexer -->|events| launcher
  indexer -->|events| hook
  indexer -->|events| boost
  indexer -->|events| affiliate
  affiliate -->|collects the creator's tax| hook
  server -->|reads| others
  launcher --> pm
  pm <--> hook
  keeper -->|buyback| hook
```

| Part | Can | Cannot |
| --- | --- | --- |
| Contracts | Launch coins, take and split the tax, pay affiliates, sell Boost time | Withdraw liquidity, mint, change a launched coin's rules |
| `indexer` | Read events and answer queries | Sign anything |
| `server` | Store pictures and text, read any token, build calldata for the admin page | Sign anything |
| `keeper` | Spend a coin's burn reserve on that same coin, then burn it | Move tax, holders' dividends or liquidity |
| `web` | Show data, prepare a transaction | Send it without the wallet |

The browser gets CAISSON's data from `web`. Its `/api/x` and `/api/rpc` routes forward to the services and the node. Only a
payment from another network goes elsewhere: the browser asks LI.FI for the offer itself.

## Life of a launch

```mermaid
sequenceDiagram
  actor C as Creator
  participant W as web
  participant S as server
  participant L as CaissonLauncher
  participant H as CaissonHook
  participant P as PoolManager
  C->>W: picture, name, rules
  W->>S: store picture and metadata
  S-->>W: address that contains the file's hash
  W->>C: one transaction to sign
  C->>L: launch(...)
  L->>L: deploy the coin
  L->>H: register its rules
  L->>P: open the pool, add the full supply
  L->>P: first buy, if there is one
  L-->>C: the coin is trading
```

It is all or nothing: if one step fails the whole transaction is undone.

## Life of a trade

Swaps go through Uniswap's Universal Router. The pool calls the hook before and after the swap, and the hook takes the
tax from the side the coin is priced in. The amount is recorded inside the PoolManager, so no token transfer happens
during the swap and none can make it fail.

The split of each tax payment, in order:

1. CAISSON's share, as it was when the coin launched: 0% for coins launched before 2 January 2027 (00:16:50 UTC), 15% of
   the tax for coins launched after that.
2. For dividend coins, the holders' part. Every balance of 1,000 coins or more earns, except the pool and the
   contracts themselves.
3. For dividend coins, the burn reserve, if the creator set one.
4. The rest is the creator's.

With the anti-sniper switch on, the hook adds up everything one transaction buys in the first 2 minutes, across several
swaps if needed, and refuses it above 1% of the supply.

Anyone can open another pool for the same coin, for example on Uniswap v2. The hook does not see those trades, so they
are not taxed.

## Affiliates

[`CaissonAffiliate`](../contracts/src/CaissonAffiliate.sol) stands beside the launch contracts and changes nothing in them.
It has no owner, no fee and no upgrade.

**Opening.** Two transactions by the creator: `open(coin, share)` and then `setCreator` on the launcher, which hands the
coin's creator role to this contract. While it holds the role it collects the creator's tax and keeps count of who owns
which part. `close` pays the creator and gives the role back.

**Trading.** The app sends a trade to `trade` when it can earn someone a share. The contract passes it on to Uniswap's
Universal Router and compares the coin's creator tax before and after. The affiliate's part is a share of exactly that
difference, so it can never be more than what the trade paid. The router pays the trader directly.

**Who earns.** The first buy through a link ties a wallet to the affiliate for that coin, and a later link does not change
it. A link of your own or of the coin's creator is ignored, and the trade goes on. The browser remembers a link for 30 days.

Two limits to know:

- Someone with two wallets can use one as the affiliate of the other. That gives back part of the creator's tax, at most the
  share the creator chose.
- The creator role must be handed over through `open`, as the app does. A role sent to the contract without it is not
  recognised.

## Stock and meme pairs

[`shared/quotes.ts`](../shared/quotes.ts) lists the 12 stock tokens with the Uniswap v3 pool that prices each one in
dollars. Every token listed there had about $150,000 or more in that pool when it was added.

- **Opening amounts.** The launcher stores them in stock tokens. They are set so the coin opens near $3,000 or $5,000 and
  are refreshed when the stock has moved far from that.
- **Prices.** The indexer reads all the pools in one call and converts trades, volumes and market caps to dollars.
- **Paying with OKB.** The app builds one Universal Router transaction: OKB to a stablecoin, to the stock, to the coin.
  Selling runs the other way. If the minimum is not reached at the end, all of it is undone.

Meme coins work the same way, listed in the same file with their deepest pool against OKB. Their dollar price is the pool's
price in OKB times the price of OKB, and the route is one step shorter: OKB to the meme coin, to the coin. Their price moves
faster than a stock's, so the admin page marks a pair whose opening amount is more than 25% off.

## Paying from another network

[`web/src/lib/app/far.ts`](../web/src/lib/app/far.ts) asks [LI.FI](https://li.fi) for an offer from Ethereum, Base, BNB Chain
or Arbitrum to OKB on X Layer. There are two transactions, both signed by the buyer:

1. On the first network, the payment goes to LI.FI's contract. OKB arrives in the same wallet on X Layer.
2. On X Layer, that OKB buys the coin with the same router call as any other buy. The hook sees a normal trade.

No CAISSON contract or server holds the money at any point. Before the wallet opens, the app compares the offer with what
the buyer asked for and refuses it when something differs: the asset, the amount, the contract, the receiver or the network
written in the call data, a minimum below 97% of the estimate, or a loss above 12%. Approvals are for the exact amount.

The crossing is remembered in the browser, so a reload continues where it was. Wallets that are contracts are turned away,
because the same address on X Layer may not belong to the same person.

## Buyback and burn

A dividend coin can reserve part of its tax to buy itself back. The keeper looks every 15 minutes. When a reserve is worth
the trip it simulates the buyback, accepts no less than 97% of that result, buys, and sends the coins to the burn address.

Only the keeper's address may start it. If the call were open to all, someone could buy first, trigger the buyback and
sell into it, all in one transaction.

## Tokens launched elsewhere

The Trade page covers tokens CAISSON did not launch. The server finds their v2, v3 and v4 pools, follows their prices on
chain, and fills in names, logos and history from GeckoTerminal.

Scan reads a token's code and its pool. A script can prove that something is there, but it cannot prove that something is
missing, so a check that finds nothing answers "unknown" and does not pass or fail the token.

## Images and metadata

Files are stored under the hash of their content. The address written into the coin therefore always leads to the same
picture and text. Links and the description can change later: the creator signs the new version, and the server checks on
chain that the signer launched the coin.

## HTTP API

Amounts are strings in the smallest unit of their token: 18 decimals for coins, OKB and stocks, 6 for USDC.

**Indexer**

| Route | Returns |
| --- | --- |
| `GET /coins` | Coins. Accepts filters (`filter=dividend`, `quote=stock`, `quote=meme`), sorting, search and paging |
| `GET /coins/:address` | One coin with rules, price and totals |
| `GET /coins/:address/trades`, `/candles`, `/holders` | Its history and holders |
| `GET /trades` | Latest trades across all coins |
| `GET /leaderboard` | Creators by tax earned, traders by volume and affiliates by what they earned, over 1 to 90 days |
| `GET /portfolio/:wallet` | Holdings and what can be claimed |
| `GET /creator/:wallet` | Coins a wallet launched and what they earned |
| `GET /affiliate/:wallet` | What a wallet earned with its links |
| `GET /boosts` | Spotlight places and the queue |
| `GET /terms` | Current launch terms, read from the launcher |
| `GET /stats`, `/price/okb`, `/info` | Totals, the OKB price, status |

**Server**

| Route | Returns |
| --- | --- |
| `POST /upload`, `POST /metadata` | Stores a picture or a coin's text |
| `GET /i/:file`, `GET /m/:file` | A stored picture or text |
| `GET`, `POST /profile/:coin` | Links and description, signed by the creator |
| `GET /scan/:token` | Scan result |
| `GET /market/tokens`, `/market/token/:address`, `/market/candles/:address`, `/market/trades/:address`, `/market/search` | Every Uniswap token on X Layer |

## Choosing a network

`CAISSON_NETWORK=fork`, the default, points everything at a local copy of X Layer on port 8546. `CAISSON_NETWORK=xlayer`
points it at mainnet. Contract addresses come from [`contracts/deployments`](../contracts/deployments).
