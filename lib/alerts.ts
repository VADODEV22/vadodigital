// Low balance alerts, sent as phone notifications (Web Push).
//
// The signing keys for push are made once and kept in the database, so
// there is nothing to configure. Each wallet can have a few devices.
// An alert goes out once each time the balance drops under the line, and
// can go out again only after the balance has been back above it.

import type { Store } from "./store.ts";

export const ALERT_LINE_USD = 1.0;
const MAX_DEVICES = 5;

export interface PushSub { endpoint: string; keys: { p256dh: string; auth: string } }
export interface Vapid { publicKey: string; privateKey: string }

export const akeys = {
  vapid: "push:vapid",
  subs: (w: string) => `push:subs:${w.toLowerCase()}`,
  wallets: "push:wallets",
  sent: (w: string) => `push:sent:${w.toLowerCase()}`,
};

/** The push keys, made the first time they're needed. */
export async function vapid(store: Store, make: () => Vapid): Promise<Vapid> {
  const raw = await store.get(akeys.vapid);
  if (raw) return JSON.parse(raw) as Vapid;
  const fresh = make();
  // two requests at once: the first one to save wins, and both use it
  await store.set(akeys.vapid, JSON.stringify(fresh), { nx: true });
  return JSON.parse((await store.get(akeys.vapid))!) as Vapid;
}

export function validSub(v: unknown): v is PushSub {
  const s = v as PushSub;
  return Boolean(s && typeof s.endpoint === "string" && /^https:\/\//.test(s.endpoint) && s.endpoint.length < 1000
    && typeof s.keys?.p256dh === "string" && typeof s.keys?.auth === "string");
}

export async function subsOf(store: Store, wallet: string): Promise<PushSub[]> {
  const raw = await store.get(akeys.subs(wallet));
  return raw ? (JSON.parse(raw) as PushSub[]) : [];
}

async function wallets(store: Store): Promise<string[]> {
  const raw = await store.get(akeys.wallets);
  return raw ? (JSON.parse(raw) as string[]) : [];
}

export async function addSub(store: Store, wallet: string, sub: PushSub): Promise<void> {
  const w = wallet.toLowerCase();
  const list = [sub, ...(await subsOf(store, w)).filter((s) => s.endpoint !== sub.endpoint)].slice(0, MAX_DEVICES);
  await store.set(akeys.subs(w), JSON.stringify(list));
  const all = await wallets(store);
  if (!all.includes(w)) await store.set(akeys.wallets, JSON.stringify([...all, w]));
}

export async function removeSub(store: Store, wallet: string, endpoint?: string): Promise<void> {
  const w = wallet.toLowerCase();
  const left = endpoint ? (await subsOf(store, w)).filter((s) => s.endpoint !== endpoint) : [];
  if (left.length) {
    await store.set(akeys.subs(w), JSON.stringify(left));
    return;
  }
  await store.del(akeys.subs(w));
  await store.set(akeys.wallets, JSON.stringify((await wallets(store)).filter((x) => x !== w)));
}

export interface Message { title: string; body: string; url: string }

export function lowBalanceMessage(shownUsd: number): Message {
  return {
    title: "Your Vado balance is low",
    body: `$${shownUsd.toFixed(2)} left. Top up now so your data doesn't stop.`,
    url: "/app",
  };
}

/** Sends to one device. Returns "gone" when the device has unsubscribed. */
export type Sender = (sub: PushSub, msg: Message) => Promise<"ok" | "gone" | "error">;

export interface AlertDeps {
  store: Store;
  /** live supplier balance for a wallet, or null if it has no eSIM */
  balance: (wallet: string) => Promise<number | null>;
  /** the balance as the user sees it */
  shown: (supplierUsd: number) => number;
  /** wallets with auto top-up on are refilled instead of alerted */
  autoOn: (wallet: string) => Promise<boolean>;
  send: Sender;
}

export type AlertResult = "sent" | "fine" | "already" | "auto" | "no_sim" | "error";

export async function checkAlert(wallet: string, d: AlertDeps): Promise<AlertResult> {
  const w = wallet.toLowerCase();
  const bal = await d.balance(w).catch(() => undefined);
  if (bal === undefined) return "error";
  if (bal === null) return "no_sim";
  if (bal >= ALERT_LINE_USD) {
    await d.store.del(akeys.sent(w)); // back above the line: the next dip can alert again
    return "fine";
  }
  if (await d.autoOn(w).catch(() => false)) return "auto";
  if (!(await d.store.set(akeys.sent(w), "1", { nx: true, exSec: 14 * 24 * 3600 }))) return "already";
  const msg = lowBalanceMessage(d.shown(bal));
  let any = false;
  for (const sub of await subsOf(d.store, w)) {
    const r = await d.send(sub, msg).catch(() => "error" as const);
    if (r === "gone") await removeSub(d.store, w, sub.endpoint);
    if (r === "ok") any = true;
  }
  if (!any) await d.store.del(akeys.sent(w)); // nothing delivered: try again next time
  return any ? "sent" : "error";
}

export async function sweepAlerts(d: AlertDeps): Promise<Record<string, number>> {
  const counts: Record<string, number> = {};
  for (const w of await wallets(d.store)) {
    const r = await checkAlert(w, d);
    counts[r] = (counts[r] ?? 0) + 1;
  }
  return counts;
}
