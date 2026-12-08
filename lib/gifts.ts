// Sending data to an X (Twitter) handle.
//
// The sender pays the normal contract, with a stand-in address worked out from
// the handle as the recipient. Nobody holds a key for that address. We keep the
// gift here, spend nothing with the supplier, and deliver it when the owner of
// the handle signs in with X and we learn their real wallet.
//
// Rules that keep money safe:
//  - A held gift is delivered through the same exactly-once path as any payment.
//  - Once a handle has been claimed it is tied to that X account id, so someone
//    who later takes over the username cannot collect gifts meant for the first owner.

import { keccak256, toBytes } from "viem";
import { addActivity, fulfil, getActivity, getSim, keys as payKeys, type PaymentEvent, type PaymentRecord } from "./fulfil.ts";
import type { Store } from "./store.ts";
import type { Supplier } from "./supplier/types.ts";

export interface HeldGift {
  id: string;
  payer: string;
  amountUnits: string;
  simFeeUnits: string;
  kind: number;
  txHash: string;
  at: string;
  /** A short message from the sender, shown when the gift is opened. */
  note?: string;
}

export const keys = {
  addr: (address: string) => `xaddr:${address.toLowerCase()}`,
  gifts: (handle: string) => `xgift:${handle}`,
  lock: (handle: string) => `xlock:${handle}`,
  owner: (handle: string) => `xowner:${handle}`,
  note: (handle: string, payer: string) => `xnote:${handle}:${payer.toLowerCase()}`,
  inbox: (handle: string) => `xinbox:${handle}`,
};

/** "@Vado_Digital " -> "vado_digital". Null if it is not a valid X handle. */
export function cleanHandle(raw: string): string | null {
  const h = raw.trim().replace(/^@/, "");
  return /^[A-Za-z0-9_]{1,15}$/.test(h) ? h.toLowerCase() : null;
}

/** A sender's note, tidied: one line, no control characters, at most 120 characters. Null if nothing is left. */
export function cleanNote(raw: string): string | null {
  const note = raw.replace(/[\u0000-\u001f\u007f]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 120).trim();
  return note || null;
}

/** Keep a note for the gift this sender is about to pay for. It waits a day at most. */
export async function saveNote(store: Store, handle: string, payer: string, note: string): Promise<void> {
  await store.set(keys.note(handle, payer), note, { exSec: 24 * 60 * 60 });
}

export interface GiftNote { from: string; note: string; usd: number; at: string }

/** Notes that came with gifts this handle has received, newest first. */
export async function inbox(store: Store, handle: string): Promise<GiftNote[]> {
  const raw = await store.get(keys.inbox(handle));
  return raw ? (JSON.parse(raw) as GiftNote[]) : [];
}

/** The stand-in address for a handle. Always the same for the same handle. */
export function handleAddress(handle: string): `0x${string}` {
  return `0x${keccak256(toBytes(`vado:x:${handle}`)).slice(-40)}`;
}

/** Remember which handle a stand-in address belongs to. Safe to call again. */
export async function registerHandle(store: Store, handle: string): Promise<`0x${string}`> {
  const address = handleAddress(handle);
  await store.set(keys.addr(address), handle);
  return address;
}

export async function handleFor(store: Store, address: string): Promise<string | null> {
  return store.get(keys.addr(address));
}

export async function pendingFor(store: Store, handle: string): Promise<HeldGift[]> {
  const raw = await store.get(keys.gifts(handle));
  return raw ? (JSON.parse(raw) as HeldGift[]) : [];
}

export interface Owner {
  /** The X account id, which does not change when the username does. */
  subject: string;
  wallet: string;
}

export async function ownerOf(store: Store, handle: string): Promise<Owner | null> {
  const raw = await store.get(keys.owner(handle));
  return raw ? (JSON.parse(raw) as Owner) : null;
}

async function withLock<T>(store: Store, handle: string, work: () => Promise<T>): Promise<T | "busy"> {
  for (let i = 0; i < 6; i++) {
    if (await store.set(keys.lock(handle), "1", { nx: true, exSec: 120 })) {
      try {
        return await work();
      } finally {
        await store.del(keys.lock(handle));
      }
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  return "busy";
}

/** Keep a payment made to a handle until its owner signs in. Nothing is spent with the supplier. */
export async function holdGift(
  ev: PaymentEvent,
  handle: string,
  deps: { store: Store; now?: () => Date },
): Promise<{ state: "done"; record: PaymentRecord } | { state: "busy" }> {
  const { store } = deps;
  const at = (deps.now ? deps.now() : new Date()).toISOString();
  const payKey = payKeys.pay(ev.id);
  const read = async () => {
    const raw = await store.get(payKey);
    return raw ? (JSON.parse(raw) as PaymentRecord) : null;
  };
  const prior = await read();
  if (prior) return { state: "done", record: prior };

  const out = await withLock(store, handle, async () => {
    const again = await read();
    if (again) return again;
    const list = await pendingFor(store, handle);
    if (!list.some((g) => g.id === String(ev.id))) {
      const note = await store.getDel(keys.note(handle, ev.payer)).catch(() => null);
      list.push({
        id: String(ev.id), payer: ev.payer.toLowerCase(), amountUnits: String(ev.amountUnits),
        simFeeUnits: String(ev.simFeeUnits), kind: ev.kind, txHash: ev.txHash, at,
        ...(note ? { note } : {}),
      });
      await store.set(keys.gifts(handle), JSON.stringify(list));
    }
    const record: PaymentRecord = {
      status: "done", outcome: "held", wallet: ev.recipient.toLowerCase(), cents: 0, newSim: false, txHash: ev.txHash, at,
    };
    await store.set(payKey, JSON.stringify(record));
    return record;
  });
  if (out === "busy") return { state: "busy" };

  await addActivity(store, ev.payer.toLowerCase(), {
    id: String(ev.id), type: "gift_out", usd: Number(ev.amountUnits) / 1e6, feeUsd: Number(ev.simFeeUnits) / 1e6,
    other: `@${handle}`, txHash: ev.txHash, at,
  }).catch(() => {});
  return { state: "done", record: out };
}

export type ClaimResult =
  | { state: "ok"; wallet: string; delivered: number; usd: number; waiting: number; newSim: boolean }
  | { state: "busy" }
  | { state: "taken" };

/**
 * Deliver every gift held for a handle to its owner's wallet.
 * `subject` is the X account id proven by the sign-in. `wallet` is where gifts go
 * the first time. After that they go to the wallet on record, which the owner
 * may have changed by linking their own.
 */
export async function claimGifts(
  who: { handle: string; subject: string; wallet: string },
  deps: { store: Store; supplier: Supplier; feeBps?: number; now?: () => Date },
): Promise<ClaimResult> {
  const { store } = deps;
  const owner = await ownerOf(store, who.handle);
  if (owner && owner.subject !== who.subject) return { state: "taken" };
  const wallet = (owner?.wallet ?? who.wallet).toLowerCase();

  const out = await withLock(store, who.handle, async () => {
    // tie the handle to this X account, and remember where its gifts go
    await store.set(keys.owner(who.handle), JSON.stringify({ subject: who.subject, wallet } satisfies Owner));
    await store.set(`xname:${wallet.toLowerCase()}`, who.handle).catch(() => {});

    const list = await pendingFor(store, who.handle);
    const left: HeldGift[] = [];
    let delivered = 0;
    let usd = 0;
    let newSim = false;
    const notes: GiftNote[] = [];
    for (const g of list) {
      const result = await fulfil(
        {
          id: BigInt(g.id), ref: `c${g.id}`, payer: g.payer, recipient: wallet, kind: g.kind,
          amountUnits: BigInt(g.amountUnits), simFeeUnits: BigInt(g.simFeeUnits), txHash: g.txHash,
        },
        deps,
      );
      if (result.state === "done") {
        delivered += 1;
        usd += Number(g.amountUnits) / 1e6;
        newSim = newSim || result.record.newSim;
        if (g.note) notes.push({ from: g.payer, note: g.note, usd: Number(g.amountUnits) / 1e6, at: g.at });
      } else {
        left.push(g);
      }
    }
    if (notes.length) {
      const all = [...notes.reverse(), ...(await inbox(store, who.handle))].slice(0, 5);
      await store.set(keys.inbox(who.handle), JSON.stringify(all)).catch(() => {});
    }
    if (left.length) await store.set(keys.gifts(who.handle), JSON.stringify(left));
    else await store.del(keys.gifts(who.handle));
    return { state: "ok" as const, wallet, delivered, usd, waiting: left.length, newSim };
  });
  return out === "busy" ? { state: "busy" } : out;
}

export type LinkResult = { state: "ok"; wallet: string } | { state: "busy" } | { state: "taken" } | { state: "none" } | { state: "has_sim" };

/**
 * Move a claimed handle's eSIM, held credit and history to a wallet its owner
 * controls, so they can top it up like anyone else. Later gifts go there too.
 * The caller must already have checked the X sign-in and the wallet's signature.
 */
export async function linkWallet(
  who: { handle: string; subject: string; to: string },
  deps: { store: Store },
): Promise<LinkResult> {
  const { store } = deps;
  const to = who.to.toLowerCase();
  const owner = await ownerOf(store, who.handle);
  if (!owner) return { state: "none" };
  if (owner.subject !== who.subject) return { state: "taken" };
  if (owner.wallet === to) return { state: "ok", wallet: to };

  const out = await withLock(store, who.handle, async (): Promise<LinkResult> => {
    const from = owner.wallet;
    const sim = await getSim(store, from);
    // one eSIM per wallet: we can't fold two into one
    if (sim && (await getSim(store, to))) return { state: "has_sim" };

    if (sim) {
      await store.set(payKeys.sim(to), JSON.stringify(sim));
      await store.del(payKeys.sim(from));
    }
    const credit = Number((await store.getDel(payKeys.credit(from))) ?? "0");
    if (credit > 0) await store.incrBy(payKeys.credit(to), credit);

    const acts = [...(await getActivity(store, from)), ...(await getActivity(store, to))]
      .sort((a, b) => (a.at < b.at ? 1 : -1))
      .slice(0, 40);
    if (acts.length) await store.set(payKeys.acts(to), JSON.stringify(acts));
    await store.del(payKeys.acts(from));

    const usage = await store.getDel(`usage:${from}`);
    if (usage && sim) await store.set(`usage:${to}`, usage);

    await store.set(keys.owner(who.handle), JSON.stringify({ subject: owner.subject, wallet: to } satisfies Owner));
    await store.set(`xname:${to.toLowerCase()}`, who.handle).catch(() => {});
    return { state: "ok", wallet: to };
  });
  return out === "busy" ? { state: "busy" } : out;
}

/** What is waiting for a handle. Payments are public on-chain, so this is safe to show. */
export async function pendingTotal(store: Store, handle: string): Promise<{ usd: number; count: number }> {
  const list = await pendingFor(store, handle);
  return { usd: list.reduce((sum, g) => sum + Number(g.amountUnits) / 1e6, 0), count: list.length };
}
