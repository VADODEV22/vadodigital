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
- **A page for every X handle.** `vado.digital/to/name` shows what is waiting for that handle, with its own share picture and a "Buy them a gigabyte" button, so anyone can use it as a tip jar.
- **Link a wallet later.** Someone who claimed with X can move their eSIM to their own wallet and top it up themselves.
- **Auto top-up.** Set an amount and a 30-day limit. The balance refills when it runs low. The limit is enforced on-chain.
- **Daily spend cap.** Pick the most you want to spend in a day. Data pauses when you reach it and comes back the next day.
- **Expensive country warning.** A clear heads-up, in the app and the rates checker, where data costs $10 per GB or more.
- **Gift notes.** Add a short message to data sent to an X handle. It shows when the gift is opened.
- **VDX points and invites.** Earn 10 VDX per $1 loaded or sent. Invite friends with your own link: you get 250 VDX and they get 50 when they make their first paid top-up, up to 50 friends. VDX is points inside the app, not a token.
- **Low balance alerts.** Turn on phone notifications in My eSIM and get one when your balance drops under $1. On iPhone, add Vado to the Home Screen first.
- **Data passport.** A stamp for every country you use Vado data in, collected when you open the app there.
- **Data Drops.** One payment, one link, split between the first people to open it. One share per X account. The sender can take back whatever isn't claimed.
- **Request data.** A "top me up" link anyone can pay from their own wallet, straight onto your eSIM.
- **Roaming vs Vado.** The dashboard shows what a $12 carrier day pass would have cost on the days you were online, next to what Vado cost, with a card to share.
- **Family plan.** One wallet pays for up to 8 people. When someone on the plan runs low, Vado tops them up from the payer's wallet, within the per-top-up amount and monthly limit the payer sets.
- **Savings that pay for data.** Save USDG in the Steakhouse USDG vault on Morpho through Vado, and the interest turns into data on your eSIM. Your deposit stays yours and comes out any time.
- **Send by link.** Pay once and get a claim link to share anywhere. Whoever opens it first signs in with email or X and gets the data, eSIM included.
- **Timed gifts.** Gifts to a handle, a group or a link can be set to open on a date, like a birthday or the day someone lands.
- **Most generous board.** `vado.digital/top` ranks everyone by data sent to other people.
- **$VD on the landing page.** A purple strip under the hero with the coin, the contract, a copy button and a Buy on Pons link. The address and Pons link live in `lib/vdtoken.json`.
- **$VD holder price.** Wallets holding enough $VD get 10% off data and earn VDX faster. Off until the token address is set.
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

### Savings

`VadoSavings` holds each saver's vault shares and what they put in. `harvest`
can be called by anyone, but it only ever takes the interest above the
deposit, and only as a `topUpFor` the saver's own wallet. Savers can switch
that off and keep the interest, and withdraw everything at any time (as far as
the vault has cash). The contract has no owner. The scheduled check harvests
for every saver with an eSIM once their interest covers the minimum top-up.
Merkl rewards on top of the vault rate aren't collected, so the rate is the
vault's base rate.

Live on Robinhood Chain at `0xC460A7ebD5Cb3Bc3bc3491e6d270EeFdFcBC1C6E`,
lending through the Steakhouse USDG vault `0xBeEff033F34C046626B8D0A041844C5d1A5409dd`.

### Data Drops

A drop is a gift held under a secret code, like a claim link, but shared. The
sender picks how many people and how much each gets (at least the eSIM fee plus
the minimum top-up), creates the drop with `POST /api/drop`, and pays the whole
amount to the drop's address with `topUpFor`. Claims go through `/d/<code>`:
sign in with X, one share per X account and per wallet. A newcomer's share pays
for their eSIM first and the rest becomes data; someone with an eSIM gets the
whole share as data. The sender can take back whatever is left as data on their
own eSIM, which closes the drop. Logic in `lib/drops.ts`.

### Request data

`vado.digital/r/@handle?a=10&m=note` (or a wallet address) shows who's asking
and opens Send with the handle, amount and note filled in. Anyone pays it from
their own wallet. Make one from the Top up screen.

### Roaming vs Vado

From the last 60 days of usage: days with real use times $12 (AT&T International
Day Pass and Verizon TravelPass), against what Vado charged on those days. The
share card is drawn in the browser. Logic in `lib/roaming.ts`.

### Family plan

`VadoFamily` lets one wallet look after other people's data. The payer adds a
member with `setMember(member, amount, cap)`: each top-up is `amount`, and no
more than `cap` can go to that member in any 30 days. The payer approves the
contract to spend USDG, and that's all the money it can touch.

When a member's data balance drops under the refill line, the scheduled job
calls `topUp(payer, member)`. Only Vado's operator can call it, and the contract
checks the limit before it moves anything. The USDG goes from the payer's wallet
straight into a `VadoPay.topUpFor` for the member, so the contract never holds
money. The member sees it in their activity as coming from the payer.

The payer can remove anyone with `removeMember`, and a member can leave with
`leave(payer)`. Up to 8 members per payer. The contract has no owner and no
settings. Members need a Vado eSIM before they can be topped up.

To deploy it: Actions tab, then "Deploy family plan", then Run workflow, and
type MAINNET. Until then the Family screen says it's coming.

### Send by link and timed gifts

A claim link is a 14-character random code with its own stand-in address,
held exactly like a gift to a handle. The first person to open it and sign in
(email or X, through Privy) owns it; nobody else can. Email sign-in has to be
switched on in the Privy dashboard.

A timed gift is held until its time. If the person has already signed in, the
scheduled check delivers it when it opens; if not, it's delivered when they
sign in after that.

### VDX, invites and the board

Points are added after a payment is delivered, once per payment, and never
block the data itself. The spender earns on what they paid: the wallet itself
for its own top-up, the sender for a gift. An invite link is
`vado.digital/?r=<code>`; the code is remembered in the browser until the
visitor signs in, and it only sticks to a wallet that has never paid. The
referral reward is paid on that wallet's first paid top-up, once.

Gifts to other people add to the giver's total on the board. A giver who has
claimed an X handle shows by that handle; everyone else shows as a short wallet.

### Low balance alerts

Web Push, with no settings to add: the signing keys are made the first time
they're needed and kept in the database. The scheduled check (every 10
minutes) looks at each wallet that has alerts on and sends one notification
per dip under $1. It can send again only after the balance has been back
above $1. Wallets with auto top-up on are refilled instead of alerted.
Devices that unsubscribe are dropped. The service worker is `public/sw.js`,
and `app/manifest.ts` lets the app be added to the home screen.

### Data passport

The supplier doesn't report where data was used, so a stamp needs two things
at once: the app is opened from that country (from Vercel's IP country), and
the eSIM has used data since the last look. Because the location comes from
the IP, stamps earn nothing.

### $VD holder price

The token address and holder lines live in `lib/vdtoken.json` (now 1,000,000 $VD for the holder price, 10,000,000 for 1.5x VDX); `VD_TOKEN`, `VD_HOLD_MIN` and `VD_HOLD_HIGH` override them. A wallet holding at least that many
whole tokens gets Vado's fee cut from 15% to 5% on its top-ups (about 10% off
the price of data) and 1.25x VDX. `VD_HOLD_HIGH` adds a 1.5x tier. Balances
are read on chain and cached for five minutes. Until those are set, nothing
changes.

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
| `contracts/src/VadoFamily.sol` | Family plan: tops up members from the payer's wallet, within the payer's limits |
| `contracts/src/VadoSavings.sol` | Savings: lends deposits through a Morpho vault; only the interest can be turned into data, only for the saver |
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
| `lib/savings.ts` | Turning savers' interest into data |
| `lib/links.ts`, `app/g` | Claim links |
| `lib/rewards.ts` | VDX points, invites and the givers' board |
| `lib/vd.ts` | $VD holder tiers and the holder price |
| `lib/alerts.ts`, `lib/push.ts` | Low balance alerts and phone notifications |
| `lib/passport.ts` | Data passport stamps |
| `app/top` | The most generous board |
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
| VadoSavings | `0xC460A7ebD5Cb3Bc3bc3491e6d270EeFdFcBC1C6E` |
| VadoFamily | Not deployed yet. See "Family plan" above |
| Savings vault | Steakhouse USDG on Morpho, `0xBeEff033F34C046626B8D0A041844C5d1A5409dd` |
| $VD token | `0xc3462d6a80ba538dce77171bcb5d02ec1fe3cc89` |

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
| `VD_TOKEN` | Optional. The $VD token address. Turns on the holder price and VDX multiplier |
| `VD_HOLD_MIN`, `VD_HOLD_HIGH` | Whole $VD needed for the holder tier, and for the higher 1.5x tier |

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
a wallet, sending to an X handle and claiming it, bulk send, VDX points and invites, the givers' board, low balance alerts, the data passport, savings, claim links and timed gifts.

Still to come: the app in more languages, sending by link, and automatic
refunds for gifts nobody claims.
