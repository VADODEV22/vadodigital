import { test } from "node:test";
import assert from "node:assert/strict";
import { KIND, fulfil, getActivity, getSim, keys, type PaymentEvent } from "./fulfil.ts";
import { MemoryStore } from "./store.ts";
import { SupplierError, type Supplier } from "./supplier/types.ts";

const USD = 1_000_000n;
const ALICE = "0xAaAaaaAAaaaAAaAAaAaaaaAAAAAaAaaaAaAaaAA1";
const BOB = "0xbbbBBBbbBbbBBbBbBBbbbBBbBbBBBBBbBbBbbbB2";

function makeSupplier() {
  const calls = { provision: 0, fund: [] as { iccid: string; usd: number }[] };
  let fundError: Error | null = null;
  let provisionError: Error | null = null;
  const supplier: Supplier = {
    name: "mock",
    async provision() {
      if (provisionError) throw provisionError;
      calls.provision++;
      return { iccid: `8944${calls.provision}`, iosInstallUrl: "https://esimsetup.apple.com/x", qrDataUrl: "data:image/png;base64,AA", raw: {} };
    },
    async fund(iccid, usd) {
      if (fundError) throw fundError;
      calls.fund.push({ iccid, usd });
    },
    async getSim(iccid) { return { iccid, balanceUsd: 0, chargedUsd: 0, raw: {} }; },
    async setEnabled() {},
    async getRates() { return []; },
    async getAccountBalanceUsd() { return 10; },
  };
  return { supplier, calls, failFund: (e: Error | null) => (fundError = e), failProvision: (e: Error | null) => (provisionError = e) };
}

const ev = (over: Partial<PaymentEvent>): PaymentEvent => ({
  id: 1n, payer: ALICE, recipient: ALICE, kind: KIND.SimPurchase,
  amountUnits: 10n * USD, simFeeUnits: 3n * USD, txHash: "0xabc", ...over,
});

test("buying an eSIM creates one and funds it once", async () => {
  const store = new MemoryStore(); const s = makeSupplier();
  const r = await fulfil(ev({}), { store, supplier: s.supplier });
  assert.equal(r.state, "done");
  assert.equal(s.calls.provision, 1);
  assert.deepEqual(s.calls.fund, [{ iccid: "89441", usd: 8.5 }]);
  assert.equal((await getSim(store, ALICE))?.iccid, "89441");

  // the same payment again changes nothing
  const again = await fulfil(ev({}), { store, supplier: s.supplier });
  assert.equal(again.state, "done");
  assert.equal(s.calls.provision, 1);
  assert.equal(s.calls.fund.length, 1);
});

test("top-up funds the existing eSIM", async () => {
  const store = new MemoryStore(); const s = makeSupplier();
  await fulfil(ev({}), { store, supplier: s.supplier });
  await fulfil(ev({ id: 2n, kind: KIND.TopUp, amountUnits: 20n * USD, simFeeUnits: 0n }), { store, supplier: s.supplier });
  assert.equal(s.calls.provision, 1);
  assert.deepEqual(s.calls.fund[1], { iccid: "89441", usd: 17 });
});

test("a second eSIM purchase turns the fee into balance instead of a second eSIM", async () => {
  const store = new MemoryStore(); const s = makeSupplier();
  await fulfil(ev({}), { store, supplier: s.supplier });
  await fulfil(ev({ id: 2n }), { store, supplier: s.supplier });
  assert.equal(s.calls.provision, 1);
  assert.deepEqual(s.calls.fund[1], { iccid: "89441", usd: 11.05 }); // (10 + 3) * 0.85
});

test("credit for a wallet with no eSIM is held, then added when the eSIM is bought", async () => {
  const store = new MemoryStore(); const s = makeSupplier();
  const drop = await fulfil(ev({ id: 1n, kind: KIND.Drop, recipient: BOB, amountUnits: 10n * USD, simFeeUnits: 0n }), { store, supplier: s.supplier });
  assert.equal(drop.state, "done");
  assert.equal(drop.state === "done" && drop.record.outcome, "held");
  assert.equal(s.calls.fund.length, 0);
  assert.equal(await store.get(keys.credit(BOB)), "850");

  await fulfil(ev({ id: 2n, payer: BOB, recipient: BOB, amountUnits: 2n * USD }), { store, supplier: s.supplier });
  assert.deepEqual(s.calls.fund, [{ iccid: "89441", usd: 10.2 }]); // 1.70 + 8.50 held
  assert.equal(await store.get(keys.credit(BOB)), null);
});

test("a drop that covers the eSIM fee creates the recipient's eSIM", async () => {
  const store = new MemoryStore(); const s = makeSupplier();
  await fulfil(ev({ kind: KIND.Drop, recipient: BOB, amountUnits: 5n * USD }), { store, supplier: s.supplier });
  assert.equal((await getSim(store, BOB))?.iccid, "89441");
  assert.equal(await getSim(store, ALICE), null);
  assert.deepEqual(s.calls.fund, [{ iccid: "89441", usd: 4.25 }]);
});

test("a clear refusal from the supplier can be retried and credits once", async () => {
  const store = new MemoryStore(); const s = makeSupplier();
  s.failFund(new SupplierError("no balance", 402, ""));
  const first = await fulfil(ev({}), { store, supplier: s.supplier });
  assert.equal(first.state, "retry");
  s.failFund(null);
  const second = await fulfil(ev({}), { store, supplier: s.supplier });
  assert.equal(second.state, "done");
  assert.equal(s.calls.provision, 1, "eSIM is not created twice");
  assert.equal(s.calls.fund.length, 1);
});

test("an unclear funding failure is parked for review, never retried", async () => {
  const store = new MemoryStore(); const s = makeSupplier();
  s.failFund(new Error("socket hang up"));
  assert.equal((await fulfil(ev({}), { store, supplier: s.supplier })).state, "review");
  s.failFund(null);
  assert.equal((await fulfil(ev({}), { store, supplier: s.supplier })).state, "review");
  assert.equal(s.calls.fund.length, 0);
});

test("if the eSIM cannot be created nothing is recorded and it can be retried", async () => {
  const store = new MemoryStore(); const s = makeSupplier();
  s.failProvision(new SupplierError("down", 503, ""));
  assert.equal((await fulfil(ev({}), { store, supplier: s.supplier })).state, "retry");
  assert.equal(await store.get(keys.pay(1n)), null);
  assert.equal(await store.get(keys.lock(1n)), null, "lock released");
  s.failProvision(null);
  assert.equal((await fulfil(ev({}), { store, supplier: s.supplier })).state, "done");
});

test("a held lock makes a second request back off", async () => {
  const store = new MemoryStore(); const s = makeSupplier();
  await store.set(keys.lock(1n), "1");
  assert.equal((await fulfil(ev({}), { store, supplier: s.supplier })).state, "busy");
  assert.equal(s.calls.provision, 0);
});

test("two requests for the same payment at the same moment credit once", async () => {
  const store = new MemoryStore(); const s = makeSupplier();
  const [a, b] = await Promise.all([fulfil(ev({}), { store, supplier: s.supplier }), fulfil(ev({}), { store, supplier: s.supplier })]);
  assert.ok([a.state, b.state].includes("done"));
  assert.equal(s.calls.provision, 1);
  assert.equal(s.calls.fund.length, 1);
});

test("activity is recorded once per payment, for both sides of a gift", async () => {
  const store = new MemoryStore(); const s = makeSupplier();
  await fulfil(ev({}), { store, supplier: s.supplier });
  await fulfil(ev({}), { store, supplier: s.supplier }); // repeat
  await fulfil(ev({ id: 2n, kind: KIND.TopUp, simFeeUnits: 0n, amountUnits: 5n * USD }), { store, supplier: s.supplier });
  await fulfil(ev({ id: 3n, kind: KIND.Drop, recipient: BOB, amountUnits: 4n * USD, simFeeUnits: 0n }), { store, supplier: s.supplier });

  const alice = await getActivity(store, ALICE);
  assert.deepEqual(alice.map((a) => a.type), ["gift_out", "topup", "esim"]);
  assert.equal(alice[2]?.usd, 10);
  assert.equal(alice[2]?.feeUsd, 3);
  assert.equal(alice[0]?.other, BOB.toLowerCase());
  const bob = await getActivity(store, BOB);
  assert.deepEqual(bob.map((a) => a.type), ["gift_in"]);
  assert.equal(bob[0]?.other, ALICE.toLowerCase());
});

test("a payment made through the swap helper counts as the wallet's own", async () => {
  const store = new MemoryStore(); const s = makeSupplier();
  const ZAP = "0x5F97152E26551d472faF5EE7F197ca949F8FB417";
  await fulfil(ev({ payer: ZAP }), { store, supplier: s.supplier, selfPayers: [ZAP] });
  assert.deepEqual((await getActivity(store, ALICE)).map((a) => a.type), ["esim"]);
  assert.deepEqual(await getActivity(store, ZAP), []);
});
