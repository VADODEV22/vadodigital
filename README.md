# Vado

A wallet-native mobile data account. Load once from your wallet, use data in any
country, pay per megabyte.

This repo holds the website, the payment contract, the supplier adapter, the
pricing maths and the database schema. Wallet connect and payments come next.

## What's here

| Path | What it is |
| --- | --- |
| `contracts/src/VadoPay.sol` | Payment contract: buy an eSIM, top up, Data Drops, capped auto-refill |
| `contracts/test/VadoPay.t.sol` | 23 tests, including a fuzz test on the refill cap |
| `app/` | The website (Next.js): landing page and the rates checker |
| `app/api/rates` | Returns fee-inclusive prices for a country. Supplier cost never reaches the browser |
| `lib/supplier/` | Supplier interface and the Citrus Mobile adapter |
| `lib/pricing.ts` | Fee, displayed rates, pack estimates, low-balance rule |
| `db/schema.sql` | Postgres tables for accounts, eSIMs, payments and drops |

## How the money moves

1. A user calls `buySim`, `topUp` or `topUpFor` on `VadoPay`. USDG goes straight
   from their wallet to the treasury. The contract never holds funds.
2. The contract emits one `Payment` event.
3. The backend sees the event, works out the credit after Vado's fee
   (`creditUsd` in `lib/pricing.ts`), and funds the user's eSIM at the supplier.
4. Auto-refill: the user approves USDG and sets a cap with `setAutoRefill`.
   When their balance is low the backend's operator key calls `pull`. It can
   only move money to the treasury, and never more than the user's cap per 30 days.

## Run the tests

Contract (needs [Foundry](https://getfoundry.sh)):

```bash
cd contracts
forge install --no-git foundry-rs/forge-std OpenZeppelin/openzeppelin-contracts@v5.1.0
forge test
```

Website and server code (needs Node 22.18 or newer):

```bash
npm install
npm run typecheck
npm test
npm run dev   # site at http://localhost:3000
```

## Live rates

Without a supplier key the rates checker only knows Nigeria, from a saved
sample. To make every country live, add `CITRUS_API_KEY` to the project's
environment variables in Vercel and redeploy. Never put the key in the repo.

## Deploy to testnet first

Robinhood Chain Testnet is chain 46630. Get free test ETH from
https://faucet.testnet.chain.robinhood.com, then:

```bash
cd contracts
cast wallet import deployer --interactive   # paste a fresh test wallet's key at the prompt
forge script script/DeployTestnet.s.sol \
  --rpc-url https://rpc.testnet.chain.robinhood.com --broadcast --account deployer
```

It prints the test USDG address and the VadoPay address. Use a wallet that
holds nothing of value. Never paste a key into a file, a commit or a chat.

## Deploy the contract to mainnet

Set the variables from `.env.example`, then:

```bash
cd contracts
forge script script/Deploy.s.sol --rpc-url $RPC_URL --broadcast --account <keystore-name>
```

Use `cast wallet import` to create the keystore so no private key is ever typed
into a command or saved in a file. Make `OWNER` and `TREASURY` a Safe. Make
`OPERATOR` a separate hot key that holds only gas.

## Checked and not checked

Checked against a real Citrus account: creating an eSIM, funding it, installing
on an iPhone, getting online in Nigeria, per-megabyte billing, and the rates
response. Charges show up several minutes late.

Not checked yet:

- The exact field names in the Citrus "create eSIM" and account balance
  responses. The adapter reads them tolerantly. Compare with one real response.
- Whether USDG supports permit, which would allow approve and pay in one step.
- The contract has tests but no outside audit. Get one before real volume.

## Next

1. Event watcher that turns `Payment` events into rows in `payments`.
2. Fulfilment job: create or fund the eSIM, mark the payment fulfilled, retry on failure.
3. Low-balance job that calls `pull` for users with auto-refill on.
4. Web app: connect wallet, buy and top up, install screen, balance.
