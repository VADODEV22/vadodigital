import { test } from "node:test";
import assert from "node:assert/strict";
import { KIND, fulfil, type PaymentEvent } from "./fulfil.ts";
import { MemoryStore } from "./store.ts";
import type { Supplier } from "./supplier/types.ts";
import { addSaver, harvestOne, monthlyGb, savers, sweepSavings, type SavingsChain } from "./savings.ts";

const USD = 1_000_000n;
const W = "0x1111111111111111111111111111111111111111";
const SAVE = "0x5555555555555555555555555555555555555555";

function supplier() {
  const funded: number[] = [];
  const s: Supplier = {
    name: "mock",
    async provision() { return { iccid: "8944", iosInstallUrl: "https://esimsetup.apple.com/x", qrDataUrl: "data:,", raw: {} }; },
    async fund(_i, usd) { funded.push(usd); },
    async getSim(iccid) { return { iccid, balanceUsd: 5, chargedUsd: 0, raw: {} }; },
    async setEnabled() {},
    async getRates() { return []; },
    async getAccountBalanceUsd() { return 10; },
  };
  return { s, funded };
}

function chain(over: Partial<{ shares: bigint; earned: bigint; keep: boolean; min: bigint }> = {}) {
  const st = { shares: 100n, earned: 3n * USD, keep: false, min: 2n * USD, harvests: 0, ...over };
  let id = 50n;
  const c: SavingsChain = {
    async shares() { return st.shares; },
    async earned() { return st.earned; },
    async keep() { return st.keep; },
    async minTopUp() { return st.min; },
    async harvest(w) {
      st.harvests++;
      const amount = st.earned; st.earned = 0n;
      return { id: id++, payer: SAVE, recipient: w, kind: KIND.TopUp, amountUnits: amount, simFeeUnits: 0n, txHash: "0xh" } satisfies PaymentEvent;
    },
  };
  return { c, st };
}

async function withSim(store: MemoryStore, sup: Supplier) {
  await fulfil({ id: 1n, payer: W, recipient: W, kind: KIND.SimPurchase, amountUnits: 5n * USD, simFeeUnits: 3n * USD, txHash: "0x1" }, { store, supplier: sup });
}

test("interest above the minimum turns into data on the saver's own eSIM", async () => {
  const store = new MemoryStore(); const { s, funded } = supplier(); const { c, st } = chain();
  await withSim(store, s);
  const before = funded.length;
  assert.equal(await harvestOne(W, { store, supplier: s, chain: c, selfPayers: [SAVE] }), "harvested");
  assert.equal(st.harvests, 1);
  assert.equal(funded.length, before + 1);
});

test("nothing happens while interest is below the minimum, or when the saver keeps it", async () => {
  const store = new MemoryStore(); const { s } = supplier();
  await withSim(store, s);
  assert.equal(await harvestOne(W, { store, supplier: s, chain: chain({ earned: USD }).c }), "growing");
  assert.equal(await harvestOne(W, { store, supplier: s, chain: chain({ keep: true }).c }), "kept");
});

test("no eSIM means no harvest, and an emptied saver is dropped from the list", async () => {
  const store = new MemoryStore(); const { s } = supplier();
  await addSaver(store, W);
  assert.equal(await harvestOne(W, { store, supplier: s, chain: chain().c }), "no_sim");
  await withSim(store, s);
  assert.deepEqual(await sweepSavings({ store, supplier: s, chain: chain({ shares: 0n }).c }), { [W]: "empty" });
  assert.deepEqual(await savers(store), []);
});

test("monthly data estimate", () => {
  assert.ok(Math.abs(monthlyGb(1200, 1, 0.035) - 3.5) < 1e-9);
  assert.equal(monthlyGb(1000, 0), 0);
});
