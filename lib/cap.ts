// Daily spend cap.
//
// The user picks a dollar amount. Once that much data has been used in a day
// (UTC), we pause data on their eSIM at the supplier. It resumes on the next
// check after midnight, or when they lift the cap or choose to carry on today.
// No money moves: the balance stays on the eSIM the whole time.
//
// Checks run every few minutes, and the supplier's usage figures lag a little,
// so a cap is reached "within minutes", never to the cent.

import { getSim } from "./fulfil.ts";
import { DEFAULT_FEE_BPS } from "./pricing.ts";
import type { Store } from "./store.ts";
import type { SimStatus, Supplier } from "./supplier/types.ts";

export const CAP_CHOICES = [1, 3, 5, 10] as const;

interface CapRule {
  /** The cap, in the dollars the user sees. */
  usd: number;
  /** Running total at the first check of the current day, in supplier dollars. */
  start?: { d: string; used: number };
  /** Set while data is paused, to the day it was paused. */
  pausedDay?: string;
  /** The user chose to carry on past the cap on this day. */
  skipDay?: string;
}

export interface CapState {
  usd: number;
  spentUsd: number;
  paused: boolean;
}

const LIST = "cap:wallets";
const key = (w: string) => `cap:${w.toLowerCase()}`;
// the same conversion the app uses everywhere: supplier dollars to the dollars the user paid in
const shown = (supplierUsd: number) => Math.floor((supplierUsd / (1 - DEFAULT_FEE_BPS / 10_000)) * 100) / 100;

async function read(store: Store, wallet: string): Promise<CapRule | null> {
  const raw = await store.get(key(wallet));
  return raw ? (JSON.parse(raw) as CapRule) : null;
}

export async function capped(store: Store): Promise<string[]> {
  return JSON.parse((await store.get(LIST)) ?? "[]") as string[];
}

type Deps = { store: Store; supplier: Supplier; now?: () => Date };
const today = (deps: Deps) => (deps.now ? deps.now() : new Date()).toISOString().slice(0, 10);

/** Set the cap, or pass null to remove it. Removing a cap brings paused data back. */
export async function setCap(wallet: string, usd: number | null, deps: Deps): Promise<CapState | null> {
  const w = wallet.toLowerCase();
  const { store } = deps;
  const rule = await read(store, w);
  const list = await capped(store);

  if (usd === null) {
    if (rule?.pausedDay) {
      const sim = await getSim(store, w);
      if (sim) await deps.supplier.setEnabled(sim.iccid, true); // if this fails the cap stays, and so does the pause
    }
    await store.del(key(w));
    if (list.includes(w)) await store.set(LIST, JSON.stringify(list.filter((x) => x !== w)));
    return null;
  }
  if (!(CAP_CHOICES as readonly number[]).includes(usd)) throw new Error("not a cap we offer");

  await store.set(key(w), JSON.stringify({ ...(rule ?? {}), usd } satisfies CapRule));
  if (!list.includes(w)) await store.set(LIST, JSON.stringify([...list, w]));
  return checkCap(w, deps);
}

/** Carry on for the rest of today even though the cap was reached. */
export async function resumeToday(wallet: string, deps: Deps): Promise<CapState | null> {
  const w = wallet.toLowerCase();
  const rule = await read(deps.store, w);
  if (!rule) return null;
  if (rule.pausedDay) {
    const sim = await getSim(deps.store, w);
    if (sim) await deps.supplier.setEnabled(sim.iccid, true);
    delete rule.pausedDay;
  }
  rule.skipDay = today(deps);
  await deps.store.set(key(w), JSON.stringify(rule));
  return checkCap(w, deps);
}

/**
 * Look at today's spend and pause or resume data as the cap says.
 * Pass `live` if the eSIM was just read, to save a supplier call.
 */
export async function checkCap(wallet: string, deps: Deps, live?: SimStatus): Promise<CapState | null> {
  const w = wallet.toLowerCase();
  const { store, supplier } = deps;
  const rule = await read(store, w);
  if (!rule) return null;
  const sim = await getSim(store, w);
  if (!sim) return { usd: rule.usd, spentUsd: 0, paused: false };

  const status = live ?? (await supplier.getSim(sim.iccid));
  if (status.chargedUsd === null) return { usd: rule.usd, spentUsd: 0, paused: Boolean(rule.pausedDay) };

  const day = today(deps);
  let changed = false;
  if (rule.start?.d !== day) {
    rule.start = { d: day, used: status.chargedUsd };
    changed = true;
  }
  const spentUsd = Math.max(0, shown(status.chargedUsd - rule.start.used));

  // a new day: bring data back
  if (rule.pausedDay && rule.pausedDay !== day) {
    await supplier.setEnabled(sim.iccid, true);
    delete rule.pausedDay;
    changed = true;
  }
  // a higher cap than what's been spent: bring data back too
  if (rule.pausedDay === day && spentUsd < rule.usd) {
    await supplier.setEnabled(sim.iccid, true);
    delete rule.pausedDay;
    changed = true;
  }
  // reached today's cap: pause, unless they chose to carry on
  if (!rule.pausedDay && rule.skipDay !== day && spentUsd >= rule.usd) {
    await supplier.setEnabled(sim.iccid, false);
    rule.pausedDay = day;
    changed = true;
  }
  if (changed) await store.set(key(w), JSON.stringify(rule));
  return { usd: rule.usd, spentUsd, paused: Boolean(rule.pausedDay) };
}

/** Check every wallet that has a cap. One wallet failing never stops the rest. */
export async function sweepCaps(deps: Deps): Promise<{ checked: number; paused: number }> {
  let paused = 0;
  const list = await capped(deps.store);
  for (const w of list) {
    const s = await checkCap(w, deps).catch(() => null);
    if (s?.paused) paused += 1;
  }
  return { checked: list.length, paused };
}
