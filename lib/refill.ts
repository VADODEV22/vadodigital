// Auto top-up: when a wallet's data balance runs low and it has set a rule
// on-chain, the operator pulls the agreed amount and the payment is fulfilled
// like any other. The contract enforces the user's amount and 30-day limit.
import { fulfil, getSim, type PaymentEvent } from "./fulfil.ts";
import { needsRefill } from "./pricing.ts";
import type { Store } from "./store.ts";
import type { Supplier } from "./supplier/types.ts";

export interface RefillChain {
  /** The wallet's on-chain rule: what each refill pulls, and what's left of this 30-day limit. */
  rule(wallet: string): Promise<{ amountUnits: bigint; roomUnits: bigint }>;
  /** What the wallet can actually pay right now: the lower of its USDG balance and its allowance. */
  spendable(wallet: string): Promise<bigint>;
  /** Pull one refill. Resolves with the payment once the transaction has confirmed. */
  pull(wallet: string): Promise<PaymentEvent | null>;
}

export type RefillOutcome = "refilled" | "not_low" | "no_rule" | "no_sim" | "limit_reached" | "cant_pay" | "busy" | "failed";

const LIST = "refill:wallets";
const lastKey = (w: string) => `refill:last:${w.toLowerCase()}`;

export interface LastCheck { outcome: RefillOutcome; at: string }

/** What happened the last time a low balance was acted on, so the app can say why nothing was added. */
export async function lastCheck(store: Store, wallet: string): Promise<LastCheck | null> {
  const raw = await store.get(lastKey(wallet));
  return raw ? (JSON.parse(raw) as LastCheck) : null;
}
const lockKey = (w: string) => `refill:lock:${w}`;

export async function listed(store: Store): Promise<string[]> {
  return JSON.parse((await store.get(LIST)) ?? "[]") as string[];
}

/** Keep the list of wallets worth checking in step with what's on-chain. */
export async function register(store: Store, wallet: string, on: boolean): Promise<void> {
  const w = wallet.toLowerCase();
  const all = (await listed(store)).filter((x) => x !== w);
  if (on) all.push(w);
  await store.set(LIST, JSON.stringify(all));
}

export async function checkOne(
  wallet: string,
  deps: { store: Store; supplier: Supplier; chain: RefillChain; selfPayers?: string[]; now?: () => Date },
): Promise<RefillOutcome> {
  const outcome = await attempt(wallet, deps);
  // remember results the person should hear about; a healthy balance or a check already running says nothing new
  if (outcome === "refilled" || outcome === "limit_reached" || outcome === "cant_pay" || outcome === "failed") {
    const at = (deps.now ? deps.now() : new Date()).toISOString();
    await deps.store.set(lastKey(wallet), JSON.stringify({ outcome, at } satisfies LastCheck)).catch(() => {});
  }
  return outcome;
}

async function attempt(
  wallet: string,
  deps: { store: Store; supplier: Supplier; chain: RefillChain; selfPayers?: string[] },
): Promise<RefillOutcome> {
  const w = wallet.toLowerCase();
  const sim = await getSim(deps.store, w);
  if (!sim) return "no_sim";
  const live = await deps.supplier.getSim(sim.iccid);
  if (!needsRefill(live.balanceUsd)) return "not_low";

  const rule = await deps.chain.rule(w);
  if (rule.amountUnits === 0n) {
    await register(deps.store, w, false);
    return "no_rule";
  }
  if (rule.roomUnits < rule.amountUnits) return "limit_reached";
  if ((await deps.chain.spendable(w)) < rule.amountUnits) return "cant_pay";

  // one refill at a time per wallet; supplier balances take a moment to catch up
  if (!(await deps.store.set(lockKey(w), "1", { nx: true, exSec: 600 }))) return "busy";
  try {
    const payment = await deps.chain.pull(w);
    if (!payment) return "failed";
    const r = await fulfil(payment, { store: deps.store, supplier: deps.supplier, selfPayers: deps.selfPayers });
    return r.state === "done" ? "refilled" : "failed";
  } catch {
    return "failed";
  }
}

export async function sweep(
  deps: { store: Store; supplier: Supplier; chain: RefillChain; selfPayers?: string[] },
): Promise<Record<string, RefillOutcome>> {
  const out: Record<string, RefillOutcome> = {};
  for (const w of await listed(deps.store)) {
    out[w] = await checkOne(w, deps).catch(() => "failed" as const);
  }
  return out;
}
