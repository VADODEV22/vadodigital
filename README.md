# Vado

One SIM. No borders.

Vado is a mobile data account you pay for from your wallet. You install one eSIM,
load a balance, and it works in more than 210 countries. Data is charged by the
megabyte at the local price, and the balance never expires.

Live at [vado.digital](https://vado.digital). Built on Robinhood Chain.

## What it does

- **One eSIM for every country.** Install once. Your phone joins a local network wherever you land.
- **Pay by the megabyte.** No plans, no caps, no expiry. The app shows your balance in GB for the country you are in.
- **Pay with USDG or a stock token.** Stock payments are swapped to USDG in the same transaction, and any unused stock is refunded.
- **Send data to anyone.** To a wallet address, or to an X handle. The person signs in with X and needs no wallet or crypto.
- **Send to many people at once.** Type several @handles and one payment covers everyone, each with their own eSIM and gift page.
- **A page for every X handle.** `vado.digital/to/name` shows what is waiting for that handle, with its own share picture.
- **Link a wallet later.** Someone who claimed with X can move their eSIM to their own wallet and top it up themselves.
- **Auto top-up.** Set an amount and a 30-day limit. The balance refills when it runs low. The limit is enforced on-chain.
- **Daily spend cap.** Pick the most you want to spend in a day. Data pauses when you reach it and comes back the next day.
- **Expensive country warning.** A clear heads-up, in the app and the rates checker, where data costs $10 per GB or more.
- **Gift notes.** Add a short message to data sent to an X handle. It shows when the gift is opened.
- **Trip planner and price map.** See what data costs in each country before you go.
- **Eight languages** on the landing and gift pages, with dark mode in the app.

## How the money moves

1. A user calls `buySim`, `topUp` or `topUpFor` on `VadoPay`. USDG goes straight
   from their wallet to the treasury. The contract never holds funds.
2. The contract emits one `Payment` event.
3. The server reads that payment from the chain by its transaction hash, works out
   the credit after Vado's fee, and funds the user's eSIM at the supplier. Each
   payment is delivered exactly once, even if the request is repeated.
4. Paying with a stock goes through `VadoZap`, which swaps on Uniswap and then
   pays `VadoPay`. The treasury only ever receives USDG.

### Sending to an X handle

The sender pays `topUpFor` with a stand-in address worked out from the handle.
Nobody holds a key for that address. The server holds the gift and spends
nothing with the supplier until the handle's owner signs in with X. Then the
gift is delivered to their wallet through the same exactly-once path. Once a
handle is claimed it is tied to that X account's ID, so a later change of
username cannot collect someone else's gifts.

### Bulk send

Several handles in the send box become one `sendMany` call on `VadoBatch`. It
takes exactly the total from the sender, pays `VadoPay` once per person, and
ends the transaction holding nothing. If one gift fails, all of them are
undone. The server reads every `Payment` event in that transaction and takes
the real sender from the helper's own `BatchSent` event. Until `VadoBatch` is
deployed, the app falls back to one payment per person, up to 10 people.

To deploy it: Actions tab, then "Deploy bulk send", then Run workflow, and type
MAINNET. It uses the same `DEPLOYER_PRIVATE_KEY` secret as the main deploy.

### Auto top-up

The user approves USDG and sets a rule with `setAutoRefill(amount, cap)`. When
their balance is low, a small operator wallet calls `pull(user)`. The operator
can only move the agreed amount to the treasury, and never more than the user's
cap in 30 days. A scheduled check runs every 10 minutes from GitHub Actions.

### Daily spend cap

The cap is checked every 10 minutes and whenever the app is opened. When today's
spend reaches it, the eSIM is paused at the supplier. It resumes on the first
check of the next day (UTC), or sooner if the user raises the cap, removes it or
chooses to carry on. No money moves, so the balance is never at risk. Usage
figures arrive a few minutes late, so a cap is reached within minutes, not to
the cent.

## What's in the repo

| Path | What it is |
| --- | --- |
| `contracts/src/VadoPay.sol` | Payment contract: buy an eSIM, top up, send data, capped auto top-up |
| `contracts/src/VadoZap.sol` | Pay with a stock token: swaps to USDG, then pays |
| `contracts/src/VadoBatch.sol` | Bulk send: pays for up to 50 recipients in one transaction and holds nothing |
| `contracts/test/` | Contract tests, including fuzz tests on the refill cap and the swap helper |
| `app/` | The website (Next.js): landing page, rates checker and price map |
| `app/app` | The wallet app: connect, buy, top up, send data, install, activity |
| `app/claim`, `app/to/[handle]` | Gift pages for data sent to an X handle |
| `app/api/` | Server routes: rates, payment delivery, account, gifts, claim, wallet linking, auto top-up |
| `lib/fulfil.ts` | Deliver-exactly-once logic |
| `lib/gifts.ts` | Holding and delivering gifts sent to an X handle |
| `lib/refill.ts`, `lib/operator.ts` | Auto top-up checks and the operator wallet |
| `lib/cap.ts` | Daily spend cap: pausing and resuming data |
| `lib/zap.ts` | Quotes and orders for paying with a stock |
| `lib/pricing.ts` | Fee, displayed rates and the low-balance rule |
| `lib/supplier/` | Supplier interface and the Citrus Mobile adapter |
| `lib/i18n.ts` | Site languages |

The running app stores its data in Upstash Redis. `db/schema.sql` is an earlier
Postgres design and is not used.

## Contracts

Robinhood Chain mainnet, chain ID 4663.

| Contract | Address |
| --- | --- |
| VadoPay | `0xcd069CC184E2414f163C302b8D6790AA417ffBaf` |
| VadoZap | `0x5F97152E26551d472faF5EE7F197ca949F8FB417` |
| USDG | `0x5fc5360D0400a0Fd4f2af552ADD042D716F1d168` |
| VadoBatch | Not deployed yet. See "Bulk send" above |

## Run it locally

Needs Node 22.18 or newer.

```bash
npm install
npm run typecheck
npm test
npm run dev   # site at http://localhost:3000
```

Contract tests need [Foundry](https://getfoundry.sh):

```bash
cd contracts
forge install --no-git foundry-rs/forge-std OpenZeppelin/openzeppelin-contracts@v5.1.0
forge test
```

## Settings

Set these in Vercel, never in the repo. `.env.example` lists them all.

| Name | What it is for |
| --- | --- |
| `CITRUS_API_KEY` | Supplier key. Without it the rates checker only shows a saved sample |
| `KV_REST_API_URL`, `KV_REST_API_TOKEN` | Upstash Redis. Added when you connect it in Vercel's Storage tab |
| `SESSION_SECRET` | Optional. Signs sign-in sessions |
| `PRIVY_APP_ID`, `PRIVY_APP_SECRET` | Optional. Turns on sending to an X handle |
| `OPERATOR_PRIVATE_KEY` | Optional. The auto top-up operator wallet. Keep a little ETH in it for fees |
| `CRON_SECRET` | Optional. Protects the auto top-up check. Use the same value as a GitHub Actions secret |

Features whose settings are missing stay hidden, so the site works with only
the supplier key and the database.

## Deploy the contracts

One tap from GitHub, no terminal:

1. Repo Settings, then Secrets and variables, then Actions. Add a secret named
   `DEPLOYER_PRIVATE_KEY`. Use a fresh wallet that only holds a little ETH on
   Robinhood Chain for gas. It gets no control over the contracts.
2. Actions tab, then "Deploy to mainnet", then Run workflow. Enter the owner
   wallet and type MAINNET to confirm.

The workflow runs the tests, deploys `VadoPay` and `VadoZap`, and saves the
addresses to `contracts/deployments/4663.json`.

## Safety notes

- The contracts never hold user funds. Payments go straight to the treasury.
- The supplier's cost never reaches the browser. Prices shown already include Vado's fee.
- The operator wallet can only trigger top-ups users have agreed to.
- Linking a wallet to a claimed eSIM needs both the X sign-in and a signature from that wallet.
- The contracts have tests but no outside audit yet.

## Status

Working on mainnet: buying an eSIM, topping up, paying with a stock, sending to
a wallet, sending to an X handle and claiming it.

Still to come: the app in more languages, sending by link, and automatic
refunds for gifts nobody claims.
