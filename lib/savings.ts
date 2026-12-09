// Savings that pay for data. Deposits live in the VadoSavings contract, which
// lends them through a Morpho USDG vault. A scheduled job turns each saver's
// interest into a top-up on their own eSIM. The contract only lets it move
// interest, never the deposit.

import { fulfil, getSim, type PaymentEvent } from "./fulfil.ts";
import type { Store } from "./store.ts";
import type { Supplier } from "./supplier/types.ts";

/** Recent base rate of the vault, used only for estimates on screen. */
export const EST_APY = 0.035;

const skeys = {
  savers: "save:wallets",
  lock: (w: string) => `save:lock:${w.toLowerCase()}`,
  last: (w: string) => `save:last:${w.toLowerCase()}`,
};

export async function savers(store: Store): Promise<string[]> {
  const raw = await store.get(skeys.savers);
  return raw ? (JSON.parse(raw) as string[]) : [];
}

export async function addSaver(store: Store, wallet: string): Promise<void> {
  const w = wallet.toLowerCase();
  const all = await savers(store);
  if (!all.includes(w)) await store.set(skeys.savers, JSON.stringify([...all, w]));
}

export async function dropSaver(store: Store, wallet: string): Promise<void> {
  const w = wallet.toLowerCase();
  await store.set(skeys.savers, JSON.stringify((await savers(store)).filter((x) => x !== w)));
}

/** What a monthly amount of interest buys, at a given price per GB. */
export function monthlyGb(depositUsd: number, perGbUsd: number, apy = EST_APY): number {
  if (!(perGbUsd > 0)) return 0;
  return (depositUsd * apy) / 12 / perGbUsd;
}

export interface SavingsChain {
  shares(wallet: string): Promise<bigint>;
  earned(wallet: string): Promise<bigint>;
  keep(wallet: string): Promise<boolean>;
  minTopUp(): Promise<bigint>;
  harvest(wallet: string): Promise<PaymentEvent | null>;
}

export type HarvestOutcome = "harvested" | "growing" | "kept" | "no_sim" | "empty" | "busy" | "failed";

export async function harvestOne(
  wallet: string,
  deps: { store: Store; supplier: Supplier; chain: SavingsChain; selfPayers?: string[]; now?: () => Date },
): Promise<HarvestOutcome> {
  const w = wallet.toLowerCase();
  if (!(await getSim(deps.store, w))) return "no_sim";
  if (!(await deps.store.set(skeys.lock(w), "1", { nx: true, exSec: 300 }))) return "busy";
  try {
    if ((await deps.chain.shares(w)) === 0n) {
      await dropSaver(deps.store, w);
      return "empty";
    }
    if (await deps.chain.keep(w)) return "kept";
    const [earned, min] = await Promise.all([deps.chain.earned(w), deps.chain.minTopUp()]);
    if (earned < min) return "growing";
    const payment = await deps.chain.harvest(w);
    if (!payment) return "failed";
    const r = await fulfil(payment, { store: deps.store, supplier: deps.supplier, selfPayers: deps.selfPayers, now: deps.now });
    if (r.state !== "done") return "failed";
    await deps.store.set(skeys.last(w), (deps.now ? deps.now() : new Date()).toISOString());
    return "harvested";
  } catch {
    return "failed";
  } finally {
    await deps.store.del(skeys.lock(w));
  }
}

export async function sweepSavings(deps: Parameters<typeof harvestOne>[1]): Promise<Record<string, HarvestOutcome>> {
  const out: Record<string, HarvestOutcome> = {};
  for (const w of await savers(deps.store)) out[w] = await harvestOne(w, deps);
  return out;
}

export async function lastHarvest(store: Store, wallet: string): Promise<string | null> {
  return store.get(skeys.last(wallet));
}
