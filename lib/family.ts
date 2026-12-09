// Family plan: one wallet pays, the people it adds never run out. When a
// member's data runs low, the operator tops them up from the payer's wallet.
// The contract enforces the payer's per-top-up amount and 30-day limit.
import { fulfil, getSim, type PaymentEvent } from "./fulfil.ts";
import { needsRefill } from "./pricing.ts";
import type { Store } from "./store.ts";
import type { Supplier } from "./supplier/types.ts";

export interface FamilyChain {
  members(payer: string): Promise<string[]>;
  /** Each top-up, and what's left of this 30-day limit. */
  rule(payer: string, member: string): Promise<{ amountUnits: bigint; roomUnits: bigint }>;
  /** The lower of the payer's USDG balance and what they let the family plan spend. */
  spendable(payer: string): Promise<bigint>;
  topUp(payer: string, member: string): Promise<PaymentEvent | null>;
}

export type FamilyOutcome = "topped_up" | "not_low" | "no_sim" | "removed" | "limit_reached" | "cant_pay" | "busy" | "failed";

const LIST = "family:payers";
const fkeys = {
  lock: (m: string) => `family:lock:${m}`,
  last: (p: string, m: string) => `family:last:${p}:${m}`,
};

export async function payers(store: Store): Promise<string[]> {
  return JSON.parse((await store.get(LIST)) ?? "[]") as string[];
}

export async function addPayer(store: Store, wallet: string): Promise<void> {
  const w = wallet.toLowerCase();
  const all = await payers(store);
  if (!all.includes(w)) await store.set(LIST, JSON.stringify([...all, w]));
}

export async function dropPayer(store: Store, wallet: string): Promise<void> {
  const w = wallet.toLowerCase();
  await store.set(LIST, JSON.stringify((await payers(store)).filter((x) => x !== w)));
}

export interface LastFamilyTopUp { outcome: FamilyOutcome; at: string }

export async function lastFor(store: Store, payer: string, member: string): Promise<LastFamilyTopUp | null> {
  const raw = await store.get(fkeys.last(payer.toLowerCase(), member.toLowerCase()));
  return raw ? (JSON.parse(raw) as LastFamilyTopUp) : null;
}

export async function topUpOne(
  payer: string,
  member: string,
  deps: { store: Store; supplier: Supplier; chain: FamilyChain; now?: () => Date },
): Promise<FamilyOutcome> {
  const p = payer.toLowerCase(), m = member.toLowerCase();
  const sim = await getSim(deps.store, m);
  if (!sim) return "no_sim";
  const live = await deps.supplier.getSim(sim.iccid);
  if (!needsRefill(live.balanceUsd)) return "not_low";
  const rule = await deps.chain.rule(p, m);
  if (rule.amountUnits === 0n) return "removed";
  let outcome: FamilyOutcome;
  if (rule.roomUnits < rule.amountUnits) outcome = "limit_reached";
  else if ((await deps.chain.spendable(p)) < rule.amountUnits) outcome = "cant_pay";
  else if (!(await deps.store.set(fkeys.lock(m), "1", { nx: true, exSec: 600 }))) return "busy";
  else {
    try {
      const payment = await deps.chain.topUp(p, m);
      // show it as coming from the payer, not from the plan's contract
      const r = payment ? await fulfil({ ...payment, payer: p }, { store: deps.store, supplier: deps.supplier, now: deps.now }) : null;
      outcome = r?.state === "done" ? "topped_up" : "failed";
    } catch {
      outcome = "failed";
    }
  }
  const at = (deps.now ? deps.now() : new Date()).toISOString();
  await deps.store.set(fkeys.last(p, m), JSON.stringify({ outcome, at } satisfies LastFamilyTopUp)).catch(() => {});
  return outcome;
}

export async function sweepFamily(
  deps: { store: Store; supplier: Supplier; chain: FamilyChain; now?: () => Date },
): Promise<Record<string, FamilyOutcome>> {
  const out: Record<string, FamilyOutcome> = {};
  for (const p of await payers(deps.store)) {
    const members = await deps.chain.members(p).catch(() => null);
    if (!members) continue;
    if (members.length === 0) { await dropPayer(deps.store, p); continue; }
    for (const m of members) out[`${p}:${m.toLowerCase()}`] = await topUpOne(p, m, deps).catch(() => "failed" as const);
  }
  return out;
}
