#!/usr/bin/env bash
# Local X Layer fork for testing the backend: deploy the CAISSON contracts and (optionally) seed example coins.
#
#   1. bash scripts/fork.sh anvil      -> starts the fork 10 hours in the past (keeps chain id 196); leave it running
#   2. bash scripts/fork.sh deploy     -> contracts/deployments/fork.json
#   3. npm run server                  -> metadata server on :5620 (the seed uploads images through it)
#   4. bash scripts/fork.sh seed       -> 9 example coins with ten hours of trades, boosts, claims (scripts/fork-seed.ts)
#      (bash scripts/fork.sh seed-min  -> the small Solidity seed: 3 coins, no images, no server needed)
#   5. npm run indexer                 -> http://localhost:5610 (API) with CAISSON_NETWORK=fork (default)
#
# Uses anvil's public test account #0 as deployer/owner/treasury and #4 as keeper. Never point this at mainnet.
set -euo pipefail
cd "$(dirname "$0")/../contracts"
export PATH="$PATH:$HOME/.foundry/bin"
RPC="${CAISSON_FORK_RPC:-http://127.0.0.1:8546}"
ANVIL0=0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80
OWNER=0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266  # anvil #0
KEEPER=0x15d34AAf54267DB7D7c367839AAf71A00a2C6A65 # anvil #4

case "${1:-}" in
  anvil)
    # Fork 36,000 blocks (about 10 hours) back, so the seed can place its trades in the past and end at "now".
    HEAD=$(cast block-number --rpc-url https://rpc.xlayer.tech)
    exec anvil --fork-url https://rpc.xlayer.tech --fork-block-number $((HEAD - 36000)) --port 8546 --silent
    ;;
  deploy)
    # Keep the chain clock where the fork is: without this the first mined block jumps to the wall clock.
    TS=$(cast block latest --field timestamp --rpc-url "$RPC")
    cast rpc evm_setNextBlockTimestamp $((TS + 5)) --rpc-url "$RPC" >/dev/null
    # The fork keeps chain id 196, so the deploy script applies its mainnet rules: owner and treasury must be given.
    CAISSON_OWNER=$OWNER CAISSON_TREASURY=$OWNER CAISSON_KEEPER=$KEEPER CAISSON_OUT=deployments/fork.json \
      forge script script/DeployCaisson.s.sol --rpc-url "$RPC" --broadcast --private-key "$ANVIL0" --slow
    cd .. && npx tsx scripts/fork-affiliate.mts
    ;;
  seed)
    cd .. && npx tsx scripts/fork-seed.ts
    ;;
  seed-min)
    CAISSON_FORK_SEED=true forge script script/SeedFork.s.sol --rpc-url "$RPC" --broadcast --slow
    ;;
  *)
    echo "usage: bash scripts/fork.sh anvil|deploy|seed|seed-min" >&2
    exit 1
    ;;
esac
