import { test } from "node:test";
import assert from "node:assert/strict";
import { fulfil, KIND, type PaymentEvent } from "./fulfil.ts";
import { addPayer, lastFor, payers, sweepFamily, topUpOne, type FamilyChain } from "./family.ts";
import { MemoryStore } from "./store.ts";
import type { Supplier } from "./supplier/types.ts";

const MOM = "0x00000000000000000000000000000000000000aa";
const KID = "0x00000000000000000000000000000000000000bb";
const FAM = "0x00000000000000000000000000000000000000ff";

function world(balanceUsd: number) {
  const funded: number[] = [];
  let bal = balanceUsd;
  const supplier = {
    name: "fake",
    provision: async () => ({ iccid: "8900000000000000002", installUrl: "u", qr: null }),
    fund: async (_i: string, usd: number) => { funded.push(usd); bal += usd; },
    getSim: async () => ({ balanceUsd: bal, chargedUsd: 0 }),
    setEnabled: async () => {},
    getRates: async () => [],
    getAccountBalanceUsd: async () => 100,
  } as unknown as Supplier;
  return { supplier, funded };
}

const ev = (id: bigint, payer: string, kind: number, amount: bigint): PaymentEvent => ({
  id, payer, recipient: KID, kind, amountUnits: amount, simFeeUnits: kind === KIND.SimPurchase ? 3_000_000n : 0n, txHash: `0x${id.toString(16).padStart(64, "0")}`,
});

function chain(over: Partial<{ members: string[]; amount: bigint; room: bigint; spendable: bigint }> = {}) {
  let n = 0;
  const c: FamilyChain = {
    members: async () => over.members ?? [KID],
    rule: async () => ({ amountUnits: over.amount ?? 5_000_000n, roomUnits: over.room ?? 20_000_000n }),
    spendable: async () => over.spendable ?? 50_000_000n,
    topUp: async () => ev(BigInt(200 + ++n), FAM, KIND.Drop, over.amount ?? 5_000_000n),
  };
  return { c, count: () => n };
}

async function kidWithSim(balanceUsd: number) {
  const store = new MemoryStore();
  const w = world(balanceUsd);
  await fulfil(ev(1n, KID, KIND.SimPurchase, 5_000_000n), { store, supplier: w.supplier });
  w.funded.length = 0;
  return { store, ...w };
}

test("tops up a member who is running low, from the payer", async () => {
  const { store, supplier, funded } = await kidWithSim(-3.6);
  const { c, count } = chain();
  assert.equal(await topUpOne(MOM, KID, { store, supplier, chain: c }), "topped_up");
  assert.equal(funded.length, 1);
  assert.equal(await topUpOne(MOM, KID, { store, supplier, chain: c }), "not_low");
  assert.equal(count(), 1);
  assert.equal((await lastFor(store, MOM, KID))?.outcome, "topped_up");
});

test("respects the payer's limit and wallet", async () => {
  const a = await kidWithSim(-3.6);
  assert.equal(await topUpOne(MOM, KID, { ...a, chain: chain({ room: 1_000_000n }).c }), "limit_reached");
  const b = await kidWithSim(-3.6);
  assert.equal(await topUpOne(MOM, KID, { ...b, chain: chain({ spendable: 0n }).c }), "cant_pay");
});

test("skips a member with no eSIM yet", async () => {
  const store = new MemoryStore();
  const { supplier } = world(0);
  assert.equal(await topUpOne(MOM, KID, { store, supplier, chain: chain().c }), "no_sim");
});

test("sweep walks every payer and drops payers with no members", async () => {
  const { store, supplier } = await kidWithSim(-3.6);
  await addPayer(store, MOM);
  const r = await sweepFamily({ store, supplier, chain: chain().c });
  assert.equal(r[`${MOM}:${KID}`], "topped_up");
  await sweepFamily({ store, supplier, chain: chain({ members: [] }).c });
  assert.deepEqual(await payers(store), []);
});
