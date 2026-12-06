import { test } from "node:test";
import assert from "node:assert/strict";
import { fulfil, KIND, type PaymentEvent } from "./fulfil.ts";
import { checkOne, lastCheck, listed, register, sweep, type RefillChain } from "./refill.ts";
import { MemoryStore } from "./store.ts";
import type { Supplier } from "./supplier/types.ts";

const W = "0x00000000000000000000000000000000000000aa";

function world(balanceUsd: number) {
  const funded: number[] = [];
  let bal = balanceUsd;
  const supplier = {
    name: "fake",
    provision: async () => ({ iccid: "8900000000000000001", installUrl: "u", qr: null }),
    fund: async (_i: string, usd: number) => { funded.push(usd); bal += usd; },
    getSim: async () => ({ balanceUsd: bal, chargedUsd: 0 }),
    setEnabled: async () => {},
    getRates: async () => [],
    getAccountBalanceUsd: async () => 100,
  } as unknown as Supplier;
  return { supplier, funded };
}

const ev = (id: bigint, kind: number, amount: bigint): PaymentEvent => ({
  id, payer: W, recipient: W, kind, amountUnits: amount, simFeeUnits: kind === KIND.SimPurchase ? 3_000_000n : 0n, txHash: `0x${id.toString(16).padStart(64, "0")}`,
});

function chain(over: Partial<{ amount: bigint; room: bigint; spendable: bigint }> = {}) {
  let pulls = 0;
  const c: RefillChain = {
    rule: async () => ({ amountUnits: over.amount ?? 5_000_000n, roomUnits: over.room ?? 20_000_000n }),
    spendable: async () => over.spendable ?? 50_000_000n,
    pull: async () => ev(BigInt(100 + ++pulls), KIND.AutoRefill, over.amount ?? 5_000_000n),
  };
  return { c, pulls: () => pulls };
}

async function withSim(balanceUsd: number) {
  const store = new MemoryStore();
  const w = world(balanceUsd);
  await fulfil(ev(1n, KIND.SimPurchase, 5_000_000n), { store, supplier: w.supplier });
  w.funded.length = 0;
  return { store, ...w };
}

test("refills when the balance is low, then holds off", async () => {
  const { store, supplier, funded } = await withSim(-3.6); // provisioning funded 4.25, leaving 0.65
  const { c, pulls } = chain();
  assert.equal(await checkOne(W, { store, supplier, chain: c }), "refilled");
  assert.deepEqual(funded, [4.25]);
  assert.equal(await checkOne(W, { store, supplier, chain: c }), "not_low");
  assert.equal(pulls(), 1);
});

test("leaves a healthy balance alone", async () => {
  const { store, supplier } = await withSim(10);
  const { c, pulls } = chain();
  assert.equal(await checkOne(W, { store, supplier, chain: c }), "not_low");
  assert.equal(pulls(), 0);
  assert.equal(await lastCheck(store, W), null); // nothing to tell them
});

test("stops at the monthly limit, an empty wallet, or a cancelled rule", async () => {
  const { store, supplier } = await withSim(-3.6);
  assert.equal(await checkOne(W, { store, supplier, chain: chain({ room: 1_000_000n }).c }), "limit_reached");
  assert.equal((await lastCheck(store, W))?.outcome, "limit_reached");
  assert.equal(await checkOne(W, { store, supplier, chain: chain({ spendable: 0n }).c }), "cant_pay");
  assert.equal((await lastCheck(store, W))?.outcome, "cant_pay");
  await register(store, W, true);
  assert.equal(await checkOne(W, { store, supplier, chain: chain({ amount: 0n }).c }), "no_rule");
  assert.deepEqual(await listed(store), []);
});

test("never pulls twice at once for one wallet", async () => {
  const { store, supplier } = await withSim(-3.6);
  let release: () => void = () => {};
  const gate = new Promise<void>((r) => { release = r; });
  let pulls = 0;
  const c: RefillChain = {
    rule: async () => ({ amountUnits: 5_000_000n, roomUnits: 20_000_000n }),
    spendable: async () => 50_000_000n,
    pull: async () => { pulls++; await gate; return ev(200n, KIND.AutoRefill, 5_000_000n); },
  };
  const first = checkOne(W, { store, supplier, chain: c });
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(await checkOne(W, { store, supplier, chain: c }), "busy");
  release();
  assert.equal(await first, "refilled");
  assert.equal(pulls, 1);
});

test("sweep checks every registered wallet", async () => {
  const { store, supplier } = await withSim(-3.6);
  await register(store, W, true);
  await register(store, W, true);
  assert.deepEqual(await listed(store), [W]);
  assert.deepEqual(await sweep({ store, supplier, chain: chain().c }), { [W]: "refilled" });
});
