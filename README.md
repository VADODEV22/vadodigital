# Vado

A wallet-native mobile data account. Load once from your wallet, use data in any
country, pay per megabyte.

This repo holds the website, the payment contract, the supplier adapter, the
pricing maths and the database schema. Wallet connect and payments come next.

## What's here

| Path | What it is |
| --- | --- |
| `contracts/src/VadoPay.sol` | Payment contract: buy an eSIM, top up, Data Drops, capped auto-refill |
| `contracts/src/VadoZap.sol` | Pay with a stock token or any token: swaps to USDG, then pays |
| `contracts/test/` | 37 tests, including fuzz tests on the refill cap and the swap helper |
| `app/` | The website (Next.js): landing page and the rates checker |
| `app/app` | The wallet app: connect, sign in, buy an eSIM, top up, send data |
| `app/api/rates` | Returns fee-inclusive prices for a country. Supplier cost never reaches the browser |
| `app/api/fulfil` | Reads a payment from the chain by transaction hash and delivers it once |
| `lib/fulfil.ts` | The deliver-exactly-once logic, with tests for retries and double requests |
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

## Deploy to mainnet

One tap from GitHub, no terminal:

1. Repo Settings, then Secrets and variables, then Actions. Add a secret named
   `DEPLOYER_PRIVATE_KEY`. Use a fresh wallet that only holds a little ETH on
   Robinhood Chain for gas. It gets no control over the contracts.
2. Actions tab, then "Deploy to mainnet", then Run workflow. Enter the owner
   wallet (your main wallet or a Safe) and type MAINNET to confirm.

The workflow runs the tests, deploys `VadoPay` and `VadoZap`, saves the
addresses to `contracts/deployments/4663.json` and verifies the source on the
explorer.

## Pay with stocks

`VadoZap` lets someone pay with a Robinhood stock token, or any other token,
in one transaction. It swaps the token to USDG on Uniswap and pays `VadoPay`
for them. The treasury only ever receives USDG. The zap holds nothing between
transactions, only uses routers the owner approved, checks how much USDG
really arrived, and refunds any unused input.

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
