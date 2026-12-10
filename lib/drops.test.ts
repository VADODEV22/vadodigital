import { test } from "node:test";
import assert from "node:assert/strict";
import { fulfil, getSim, KIND, type PaymentEvent } from "./fulfil.ts";
import { claimDrop, createDrop, dropName, dropState, returnLeftover } from "./drops.ts";
import { holdGift } from "./gifts.ts";
import { MemoryStore } from "./store.ts";
import type { Supplier } from "./supplier/types.ts";

const PAYER = "0x00000000000000000000000000000000000000aa";
const U = 1_000_000n;

function world() {
  const funded: number[] = [];
  let n = 0;
  const supplier = {
    name: "fake",
    provision: async () => ({ iccid: `89000000000000000${String(++n).padStart(2, "0")}`, installUrl: "u", qr: null }),
    fund: async (_i: string, usd: number) => { funded.push(usd); },
    getSim: async () => ({ balanceUsd: 5, chargedUsd: 0 }),
    setEnabled: async () => {},
    getRates: async () => [],
    getAccountBalanceUsd: async () => 1000,
  } as unknown as Supplier;
  return { supplier, funded };
}

async function liveDrop(n = 3, share = 5n * U) {
  const store = new MemoryStore();
  const w = world();
  const { code, address } = await createDrop(store, { payer: PAYER, n, shareUnits: share, simFeeUnits: 3n * U, note: "gm" });
  const ev: PaymentEvent = { id: 77n, payer: PAYER, recipient: address, kind: KIND.Drop, amountUnits: share * BigInt(n), simFeeUnits: 0n, txHash: `0x${"7".repeat(64)}` };
  await holdGift(ev, dropName(code), { store });
  return { store, code, ...w };
}

const who = (i: number) => ({ x: `user${i}`, wallet: `0x${String(i).padStart(40, "0")}` });

test("first N people each get a share, newcomers get an eSIM", async () => {
  const { store, supplier, code } = await liveDrop(2);
  const a = await claimDrop(code, who(1), { store, supplier });
  assert.equal(a.state, "ok");
  assert.ok(a.state === "ok" && a.newSim && a.left === 1);
  assert.ok(await getSim(store, who(1).wallet));
  const b = await claimDrop(code, who(2), { store, supplier });
  assert.equal(b.state, "ok");
  assert.equal((await claimDrop(code, who(3), { store, supplier })).state, "gone");
});

test("one per X account and per wallet", async () => {
  const { store, supplier, code } = await liveDrop(3);
  await claimDrop(code, who(1), { store, supplier });
  assert.equal((await claimDrop(code, { x: "USER1", wallet: who(9).wallet }, { store, supplier })).state, "already");
  assert.equal((await claimDrop(code, { x: "other", wallet: who(1).wallet }, { store, supplier })).state, "already");
});

test("someone with an eSIM gets the whole share as data", async () => {
  const { store, supplier, funded, code } = await liveDrop(2);
  const w = who(4).wallet;
  await fulfil({ id: 1n, payer: w, recipient: w, kind: KIND.SimPurchase, amountUnits: 5n * U, simFeeUnits: 3n * U, txHash: `0x${"1".repeat(64)}` }, { store, supplier });
  funded.length = 0;
  const r = await claimDrop(code, who(4), { store, supplier });
  assert.equal(r.state, "ok");
  assert.ok(r.state === "ok" && !r.newSim);
  assert.equal(funded.length, 1);
});

test("an unpaid drop can't be claimed", async () => {
  const store = new MemoryStore();
  const { supplier } = world();
  const { code } = await createDrop(store, { payer: PAYER, n: 2, shareUnits: 5n * U, simFeeUnits: 3n * U, note: null });
  assert.equal((await claimDrop(code, who(1), { store, supplier })).state, "unfunded");
});

test("the sender takes back what's left, and then it's closed", async () => {
  const { store, supplier, code } = await liveDrop(3);
  await claimDrop(code, who(1), { store, supplier });
  assert.equal((await returnLeftover(code, who(2).wallet, { store, supplier })).state, "not_yours");
  assert.equal((await returnLeftover(code, PAYER, { store, supplier })).state, "no_sim");
  await fulfil({ id: 2n, payer: PAYER, recipient: PAYER, kind: KIND.SimPurchase, amountUnits: 5n * U, simFeeUnits: 3n * U, txHash: `0x${"2".repeat(64)}` }, { store, supplier });
  const r = await returnLeftover(code, PAYER, { store, supplier });
  assert.ok(r.state === "ok" && r.usd === 10);
  assert.equal((await dropState(store, code))?.left, 0);
  assert.equal((await claimDrop(code, who(5), { store, supplier })).state, "gone");
  assert.equal((await returnLeftover(code, PAYER, { store, supplier })).state, "empty");
});
