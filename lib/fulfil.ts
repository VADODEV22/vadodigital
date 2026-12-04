// Turns one on-chain Payment event into supplier actions, exactly once.
//
// Rules that keep money safe:
//  - A payment that is marked done is never processed again.
//  - A lock stops two requests working on the same payment at once.
//  - The record is set to "funding" before the supplier is asked to add
//    credit. If we cannot tell whether that call landed, the payment is parked
//    for a human to check instead of being retried, so nobody is credited twice.

import { DEFAULT_FEE_BPS, creditCents } from "./pricing.ts";
import type { Store } from "./store.ts";
import { SupplierError, type Supplier } from "./supplier/types.ts";

export const KIND = { SimPurchase: 0, TopUp: 1, Drop: 2, AutoRefill: 3 } as const;

export interface PaymentEvent {
  id: bigint;
  payer: string;
  recipient: string;
  kind: number;
  amountUnits: bigint;
  simFeeUnits: bigint;
  txHash: string;
  /** Set when a held gift is delivered later, so it gets its own record and lock. */
  ref?: string;
}

export interface SimRecord {
  iccid: string;
  installUrl: string | null;
  qr: string | null;
  createdAt: string;
  paymentId: string;
}

export type PaymentStatus = "done" | "funding" | "failed";

export interface PaymentRecord {
  status: PaymentStatus;
  /** funded: credit added to an eSIM. held: saved until the wallet has an eSIM. */
  outcome?: "funded" | "held";
  wallet: string;
  cents: number;
  newSim: boolean;
  txHash: string;
  error?: string;
  at: string;
}

export type FulfilResult =
  | { state: "done"; record: PaymentRecord }
  | { state: "busy" }
  | { state: "review" }
  | { state: "retry"; error: string };

export interface Activity {
  id: string;
  type: "esim" | "topup" | "refill" | "gift_in" | "gift_out";
  /** Data balance added, in the dollars the payer paid. */
  usd: number;
  /** One-time eSIM fee paid with it, if any. */
  feeUsd: number;
  /** The other wallet, for gifts. */
  other?: string;
  txHash: string;
  at: string;
}

const MAX_ACTIVITY = 40;

export async function getActivity(store: Store, wallet: string): Promise<Activity[]> {
  const raw = await store.get(keys.acts(wallet));
  return raw ? (JSON.parse(raw) as Activity[]) : [];
}

export async function addActivity(store: Store, wallet: string, entry: Activity): Promise<void> {
  const list = await getActivity(store, wallet);
  if (list.some((a) => a.id === entry.id && a.type === entry.type)) return;
  await store.set(keys.acts(wallet), JSON.stringify([entry, ...list].slice(0, MAX_ACTIVITY)));
}

export const keys = {
  acts: (wallet: string) => `acts:${wallet.toLowerCase()}`,
  pay: (id: bigint | string) => `pay:${id}`,
  lock: (id: bigint | string) => `lock:${id}`,
  sim: (wallet: string) => `sim:${wallet.toLowerCase()}`,
  credit: (wallet: string) => `credit:${wallet.toLowerCase()}`,
};

export async function getSim(store: Store, wallet: string): Promise<SimRecord | null> {
  const raw = await store.get(keys.sim(wallet));
  return raw ? (JSON.parse(raw) as SimRecord) : null;
}

export async function fulfil(
  ev: PaymentEvent,
  deps: { store: Store; supplier: Supplier; feeBps?: number; now?: () => Date; selfPayers?: string[] },
): Promise<FulfilResult> {
  const result = await deliver(ev, deps);
  if (result.state === "done") {
    // The activity list is a convenience. It must never undo a delivered payment.
    await logActivity(ev, result.record, deps).catch(() => {});
  }
  return result;
}

async function logActivity(
  ev: PaymentEvent,
  record: PaymentRecord,
  deps: { store: Store; now?: () => Date; selfPayers?: string[] },
): Promise<void> {
  const payer = ev.payer.toLowerCase();
  const wallet = ev.recipient.toLowerCase();
  // paying through our own swap helper is still the wallet paying for itself
  const self = payer === wallet || (deps.selfPayers ?? []).some((p) => p.toLowerCase() === payer);
  const base = {
    id: String(ev.id),
    usd: Number(ev.amountUnits) / 1e6,
    feeUsd: Number(ev.simFeeUnits) / 1e6,
    txHash: ev.txHash,
    at: record.at,
  };
  const type: Activity["type"] =
    ev.kind === KIND.AutoRefill ? "refill" : !self ? "gift_in" : record.newSim ? "esim" : "topup";
  await addActivity(deps.store, wallet, { ...base, type, ...(self ? {} : { other: payer }) });
  if (!self) await addActivity(deps.store, payer, { ...base, type: "gift_out", other: wallet });
}

async function deliver(
  ev: PaymentEvent,
  deps: { store: Store; supplier: Supplier; feeBps?: number; now?: () => Date },
): Promise<FulfilResult> {
  const { store, supplier } = deps;
  const feeBps = deps.feeBps ?? DEFAULT_FEE_BPS;
  const now = () => (deps.now ? deps.now() : new Date()).toISOString();
  const wallet = ev.recipient.toLowerCase();
  const pid = ev.ref ?? String(ev.id);
  const payKey = keys.pay(pid);

  const prior = await readRecord(store, payKey);
  if (prior?.status === "done") return { state: "done", record: prior };
  if (prior?.status === "funding") return { state: "review" };

  if (!(await store.set(keys.lock(pid), "1", { nx: true, exSec: 120 }))) return { state: "busy" };
  try {
    // re-check inside the lock
    const again = await readRecord(store, payKey);
    if (again?.status === "done") return { state: "done", record: again };
    if (again?.status === "funding") return { state: "review" };

    let sim = await getSim(store, wallet);
    let newSim = false;
    let units = ev.amountUnits;

    if (!sim && ev.simFeeUnits > 0n) {
      const made = await supplier.provision({ reference: `vado-${pid}`, label: `Vado ${wallet.slice(0, 10)}` });
      sim = { iccid: made.iccid, installUrl: made.iosInstallUrl, qr: made.qrDataUrl, createdAt: now(), paymentId: pid };
      await store.set(keys.sim(wallet), JSON.stringify(sim));
      newSim = true;
    } else if (sim && ev.simFeeUnits > 0n && sim.paymentId === pid) {
      // A second try at the payment that made this eSIM: the fee is already used.
      newSim = true;
    } else if (sim && ev.simFeeUnits > 0n) {
      // They already have an eSIM, so the fee they paid becomes balance.
      units += ev.simFeeUnits;
    }

    const cents = creditCents(units, feeBps);

    if (!sim) {
      // No eSIM yet and no fee paid: keep the credit until one exists.
      await store.incrBy(keys.credit(wallet), cents);
      const record: PaymentRecord = { status: "done", outcome: "held", wallet, cents, newSim: false, txHash: ev.txHash, at: now() };
      await store.set(payKey, JSON.stringify(record));
      return { state: "done", record };
    }

    const held = Number((await store.getDel(keys.credit(wallet))) ?? "0");
    const total = cents + held;
    const base: PaymentRecord = { status: "funding", wallet, cents: total, newSim, txHash: ev.txHash, at: now() };
    await store.set(payKey, JSON.stringify(base));

    if (total > 0) {
      try {
        await supplier.fund(sim.iccid, total / 100);
      } catch (e) {
        // A clear "no" from the supplier is safe to retry. Anything else is not.
        if (e instanceof SupplierError && e.status >= 400 && e.status < 500) {
          if (held > 0) await store.incrBy(keys.credit(wallet), held);
          const failed: PaymentRecord = { ...base, status: "failed", cents, error: `supplier ${e.status}` };
          await store.set(payKey, JSON.stringify(failed));
          return { state: "retry", error: failed.error! };
        }
        return { state: "review" };
      }
    }

    const record: PaymentRecord = { ...base, status: "done", outcome: "funded", at: now() };
    await store.set(payKey, JSON.stringify(record));
    return { state: "done", record };
  } catch (e) {
    // Failed before any credit was sent (for example the eSIM could not be created).
    const msg = e instanceof SupplierError ? `supplier ${e.status}` : "unexpected error";
    return { state: "retry", error: msg };
  } finally {
    await store.del(keys.lock(pid));
  }
}

async function readRecord(store: Store, key: string): Promise<PaymentRecord | null> {
  const raw = await store.get(key);
  return raw ? (JSON.parse(raw) as PaymentRecord) : null;
}
