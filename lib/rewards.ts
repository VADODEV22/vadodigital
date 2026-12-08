// VDX points, referrals and the most-generous board.
//
// VDX is points inside Vado, not a token. Every rule here is applied once per
// payment: a "seen" marker is set before anything is added, so calling this
// again for the same payment changes nothing.

import { keccak256, toBytes } from "viem";
import type { Store } from "./store.ts";

export const VDX = {
  /** points per dollar of data bought or sent */
  PER_USD: 10,
  /** paid to the referrer when a friend makes their first paid top-up */
  REFERRAL: 250,
  /** paid to the friend on that same first top-up */
  WELCOME: 50,
  /** most friends one wallet can be paid for */
  MAX_REFERRALS: 50,
} as const;

/** VD holders earn more: tier 1 and tier 2. */
export const MULTIPLIER = [1, 1.25, 1.5] as const;

const BOARD_SIZE = 100;

export const rkeys = {
  code: (code: string) => `ref:code:${code}`,
  mine: (w: string) => `ref:mine:${w.toLowerCase()}`,
  by: (w: string) => `ref:by:${w.toLowerCase()}`,
  paid: (w: string) => `ref:paid:${w.toLowerCase()}`,
  count: (w: string) => `ref:count:${w.toLowerCase()}`,
  vdx: (w: string) => `vdx:${w.toLowerCase()}`,
  seen: (pid: string) => `vdx:seen:${pid}`,
  gave: (w: string) => `gen:${w.toLowerCase()}`,
  gaveSeen: (pid: string) => `gen:seen:${pid}`,
  board: "gen:board",
  name: (w: string) => `xname:${w.toLowerCase()}`,
};

/** A short code for a wallet's invite link. The same wallet always gets the same code. */
export function codeOf(wallet: string): string {
  return keccak256(toBytes(`vado:ref:${wallet.toLowerCase()}`)).slice(2, 10);
}

export function cleanCode(raw: string): string | null {
  const c = raw.trim().toLowerCase();
  return /^[0-9a-f]{8}$/.test(c) ? c : null;
}

/** The wallet's invite code, saved so a link can be traced back to it. */
export async function myCode(store: Store, wallet: string): Promise<string> {
  const w = wallet.toLowerCase();
  const saved = await store.get(rkeys.mine(w));
  if (saved) return saved;
  const code = codeOf(w);
  await store.set(rkeys.code(code), w);
  await store.set(rkeys.mine(w), code);
  return code;
}

export type BindResult = "ok" | "unknown" | "self" | "taken" | "existing";

/**
 * Record who invited a wallet. Only works once, only for a wallet that has
 * never paid for anything, and never for your own code.
 */
export async function bindReferrer(store: Store, wallet: string, code: string, hasHistory: boolean): Promise<BindResult> {
  const w = wallet.toLowerCase();
  const referrer = await store.get(rkeys.code(code));
  if (!referrer) return "unknown";
  if (referrer === w) return "self";
  if (hasHistory) return "existing";
  if (!(await store.set(rkeys.by(w), referrer, { nx: true }))) return "taken";
  return "ok";
}

export interface PaidEvent {
  /** a unique id for the payment */
  pid: string;
  payer: string;
  recipient: string;
  usd: number;
  /** the wallet paid for its own eSIM (directly or through a Vado helper) */
  self: boolean;
}

export interface Award { wallet: string; vdx: number; why: "spend" | "referral" | "welcome" }

/**
 * Points for one payment: the spender earns VDX on what they paid, and a
 * friend's first paid top-up pays both the friend and whoever invited them.
 */
export async function awardPayment(store: Store, ev: PaidEvent, tierOf: (w: string) => Promise<number>): Promise<Award[]> {
  if (!(await store.set(rkeys.seen(ev.pid), "1", { nx: true }))) return [];
  const out: Award[] = [];
  const give = async (wallet: string, base: number, why: Award["why"]) => {
    const tier = await tierOf(wallet).catch(() => 0);
    const vdx = Math.floor(base * (MULTIPLIER[tier] ?? 1));
    if (vdx <= 0) return;
    await store.incrBy(rkeys.vdx(wallet), vdx);
    out.push({ wallet: wallet.toLowerCase(), vdx, why });
  };

  const spender = ev.self ? ev.recipient : ev.payer;
  await give(spender, ev.usd * VDX.PER_USD, "spend");

  if (ev.self) {
    const referrer = await store.get(rkeys.by(ev.recipient));
    if (referrer && (await store.set(rkeys.paid(ev.recipient), "1", { nx: true }))) {
      const n = await store.incrBy(rkeys.count(referrer), 1);
      if (n <= VDX.MAX_REFERRALS) {
        await give(referrer, VDX.REFERRAL, "referral");
        await give(ev.recipient, VDX.WELCOME, "welcome");
      }
    }
  }
  return out;
}

export interface BoardRow { wallet: string; cents: number; handle?: string | null }

/** Add a gift to the giver's total and keep the top of the board current. */
export async function recordGift(store: Store, pid: string, payer: string, usd: number): Promise<void> {
  if (usd <= 0) return;
  if (!(await store.set(rkeys.gaveSeen(pid), "1", { nx: true }))) return;
  const w = payer.toLowerCase();
  const total = await store.incrBy(rkeys.gave(w), Math.round(usd * 100));
  const rows = await board(store);
  const next = [{ wallet: w, cents: total }, ...rows.filter((r) => r.wallet !== w)]
    .sort((a, b) => b.cents - a.cents)
    .slice(0, BOARD_SIZE);
  await store.set(rkeys.board, JSON.stringify(next.map(({ wallet, cents }) => ({ wallet, cents }))));
}

export async function board(store: Store): Promise<BoardRow[]> {
  const raw = await store.get(rkeys.board);
  return raw ? (JSON.parse(raw) as BoardRow[]) : [];
}

/** The board with X handles filled in where the giver has claimed one. */
export async function boardWithNames(store: Store, limit = 50): Promise<BoardRow[]> {
  const rows = (await board(store)).slice(0, limit);
  return Promise.all(rows.map(async (r) => ({ ...r, handle: await store.get(rkeys.name(r.wallet)).catch(() => null) })));
}

export async function rewardsFor(store: Store, wallet: string) {
  const w = wallet.toLowerCase();
  const [code, vdx, count, gave] = await Promise.all([
    myCode(store, w),
    store.get(rkeys.vdx(w)),
    store.get(rkeys.count(w)),
    store.get(rkeys.gave(w)),
  ]);
  return {
    code,
    vdx: Number(vdx ?? 0),
    referrals: Math.min(Number(count ?? 0), VDX.MAX_REFERRALS),
    maxReferrals: VDX.MAX_REFERRALS,
    gaveUsd: Number(gave ?? 0) / 100,
  };
}
