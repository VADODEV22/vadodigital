// Data Drops: one payment, one link, and the first people to open it split it.
// Each person gets the same share. Someone new spends part of theirs on the
// eSIM; someone who already has one gets it all as data. One claim per X
// account and per wallet. The sender can take back whatever is left.

import { keccak256, toBytes } from "viem";
import { fulfil, getSim, KIND } from "./fulfil.ts";
import { keys, pendingFor, withLock } from "./gifts.ts";
import { newCode } from "./links.ts";
import type { Store } from "./store.ts";
import type { Supplier } from "./supplier/types.ts";

export const MIN_PEOPLE = 2;
export const MAX_PEOPLE = 100;

export interface DropMeta {
  payer: string;
  n: number;
  shareUnits: string;
  simFeeUnits: string;
  note: string | null;
  at: string;
  closed?: boolean;
}
export interface DropClaim { x: string; wallet: string; at: string }

export const dropName = (code: string) => `*${code}`;
export function dropAddress(code: string): `0x${string}` {
  return `0x${keccak256(toBytes(`vado:drop:${code}`)).slice(-40)}`;
}
const dk = {
  meta: (c: string) => `drop:meta:${c}`,
  claims: (c: string) => `drop:claims:${c}`,
  mine: (w: string) => `drop:mine:${w.toLowerCase()}`,
};

export async function createDrop(
  store: Store,
  o: { payer: string; n: number; shareUnits: bigint; simFeeUnits: bigint; note: string | null; now?: Date },
): Promise<{ code: string; address: `0x${string}` }> {
  const code = newCode();
  const address = dropAddress(code);
  const meta: DropMeta = {
    payer: o.payer.toLowerCase(), n: o.n, shareUnits: String(o.shareUnits), simFeeUnits: String(o.simFeeUnits),
    note: o.note, at: (o.now ?? new Date()).toISOString(),
  };
  await store.set(dk.meta(code), JSON.stringify(meta));
  await store.set(keys.addr(address), dropName(code));
  const mine = JSON.parse((await store.get(dk.mine(o.payer))) ?? "[]") as string[];
  await store.set(dk.mine(o.payer), JSON.stringify([code, ...mine].slice(0, 20)));
  return { code, address };
}

export async function myDrops(store: Store, wallet: string): Promise<string[]> {
  return JSON.parse((await store.get(dk.mine(wallet))) ?? "[]") as string[];
}

export interface DropState {
  meta: DropMeta;
  claims: DropClaim[];
  fundedUnits: bigint;
  /** How many more people can still claim. */
  left: number;
}

export async function dropState(store: Store, code: string): Promise<DropState | null> {
  const raw = await store.get(dk.meta(code));
  if (!raw) return null;
  const meta = JSON.parse(raw) as DropMeta;
  const claims = JSON.parse((await store.get(dk.claims(code))) ?? "[]") as DropClaim[];
  const fundedUnits = (await pendingFor(store, dropName(code))).reduce((t, g) => t + BigInt(g.amountUnits) + BigInt(g.simFeeUnits), 0n);
  const share = BigInt(meta.shareUnits);
  const paidFor = share > 0n ? Number(fundedUnits / share) : 0;
  const left = meta.closed ? 0 : Math.max(0, Math.min(meta.n, paidFor) - claims.length);
  return { meta, claims, fundedUnits, left };
}

export type DropClaimResult =
  | { state: "ok"; usd: number; newSim: boolean; left: number; note: string | null }
  | { state: "none" | "unfunded" | "gone" | "already" | "busy" | "failed" };

export async function claimDrop(
  code: string,
  who: { x: string; wallet: string },
  deps: { store: Store; supplier: Supplier; now?: () => Date },
): Promise<DropClaimResult> {
  const { store } = deps;
  const x = who.x.toLowerCase(), wallet = who.wallet.toLowerCase();
  const out = await withLock(store, dropName(code), async (): Promise<DropClaimResult> => {
    const s = await dropState(store, code);
    if (!s) return { state: "none" };
    if (s.fundedUnits === 0n) return { state: "unfunded" };
    if (s.claims.some((c) => c.x === x || c.wallet === wallet)) return { state: "already" };
    if (s.left <= 0) return { state: "gone" };
    const gifts = await pendingFor(store, dropName(code));
    const first = gifts[0]!;
    const share = BigInt(s.meta.shareUnits);
    const fee = (await getSim(store, wallet)) ? 0n : BigInt(s.meta.simFeeUnits);
    const r = await fulfil(
      {
        id: BigInt(first.id), ref: `d${code}:${s.claims.length}`, payer: s.meta.payer, recipient: wallet, kind: KIND.Drop,
        amountUnits: share - fee, simFeeUnits: fee, txHash: first.txHash,
      },
      deps,
    );
    if (r.state !== "done") return { state: r.state === "busy" ? "busy" : "failed" };
    const at = (deps.now ? deps.now() : new Date()).toISOString();
    await store.set(dk.claims(code), JSON.stringify([...s.claims, { x, wallet, at }]));
    return { state: "ok", usd: Number(share) / 1e6, newSim: r.record.newSim, left: s.left - 1, note: s.meta.note };
  });
  return out === "busy" ? { state: "busy" } : out;
}

export type ReturnResult = { state: "ok"; usd: number } | { state: "none" | "not_yours" | "empty" | "no_sim" | "busy" | "failed" };

/** The sender takes back what nobody claimed, as data on their own eSIM. Closes the drop. */
export async function returnLeftover(
  code: string,
  payer: string,
  deps: { store: Store; supplier: Supplier; now?: () => Date },
): Promise<ReturnResult> {
  const { store } = deps;
  const p = payer.toLowerCase();
  const out = await withLock(store, dropName(code), async (): Promise<ReturnResult> => {
    const s = await dropState(store, code);
    if (!s) return { state: "none" };
    if (s.meta.payer !== p) return { state: "not_yours" };
    const used = BigInt(s.meta.shareUnits) * BigInt(s.claims.length);
    const back = s.fundedUnits - used;
    if (s.meta.closed || back <= 0n) return { state: "empty" };
    if (!(await getSim(store, p))) return { state: "no_sim" };
    const first = (await pendingFor(store, dropName(code)))[0]!;
    const r = await fulfil(
      { id: BigInt(first.id), ref: `d${code}:back`, payer: p, recipient: p, kind: KIND.TopUp, amountUnits: back, simFeeUnits: 0n, txHash: first.txHash },
      deps,
    );
    if (r.state !== "done") return { state: r.state === "busy" ? "busy" : "failed" };
    await store.set(dk.meta(code), JSON.stringify({ ...s.meta, closed: true } satisfies DropMeta));
    return { state: "ok", usd: Number(back) / 1e6 };
  });
  return out === "busy" ? { state: "busy" } : out;
}
