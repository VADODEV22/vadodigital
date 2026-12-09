import assert from "node:assert/strict";
import { test } from "node:test";
import { getActivity, getSim, keys as payKeys, type PaymentEvent } from "./fulfil.ts";
import { claimGifts, cleanHandle, cleanNote, handleAddress, handleFor, holdGift, inbox, linkWallet, pendingFor, registerHandle, saveNote } from "./gifts.ts";
import { MemoryStore } from "./store.ts";
import { SupplierError, type Supplier } from "./supplier/types.ts";

const PAYER = "0x1111111111111111111111111111111111111111";
const WALLET = "0x2222222222222222222222222222222222222222";

function fakeSupplier(opts: { failFund?: number } = {}) {
  const calls = { provision: 0, fund: [] as number[] };
  const supplier = {
    async provision() {
      calls.provision += 1;
      return { iccid: `8900${calls.provision}`, iosInstallUrl: "https://install", qrDataUrl: null };
    },
    async fund(_iccid: string, usd: number) {
      if (opts.failFund) throw new SupplierError("no", opts.failFund, "");
      calls.fund.push(usd);
    },
    async getSim() {
      return { balanceUsd: 0, chargedUsd: 0 };
    },
  } as unknown as Supplier;
  return { supplier, calls };
}

function gift(id: bigint, handle: string, usd = 10, fee = 3): PaymentEvent {
  return {
    id, payer: PAYER, recipient: handleAddress(handle), kind: 1,
    amountUnits: BigInt(usd * 1e6), simFeeUnits: BigInt(fee * 1e6), txHash: `0x${String(id).padStart(64, "0")}`,
  };
}

test("handles are cleaned and map to one fixed address", () => {
  assert.equal(cleanHandle(" @Vado_Digital"), "vado_digital");
  assert.equal(cleanHandle("has space"), null);
  assert.equal(cleanHandle("waytoolongforanxhandle"), null);
  assert.equal(cleanHandle("0x1111111111111111111111111111111111111111"), null);
  assert.equal(handleAddress("vado"), handleAddress("vado"));
  assert.notEqual(handleAddress("vado"), handleAddress("vado_"));
  assert.match(handleAddress("vado"), /^0x[0-9a-f]{40}$/);
});

test("a gift to a handle is held and nothing is spent with the supplier", async () => {
  const store = new MemoryStore();
  const { supplier, calls } = fakeSupplier();
  const address = await registerHandle(store, "sam");
  assert.equal(await handleFor(store, address), "sam");

  const held = await holdGift(gift(7n, "sam"), "sam", { store });
  assert.equal(held.state, "done");
  await holdGift(gift(7n, "sam"), "sam", { store }); // asked twice
  assert.equal((await pendingFor(store, "sam")).length, 1);
  assert.equal(calls.provision, 0);
  assert.deepEqual(calls.fund, []);
  assert.equal((await getActivity(store, PAYER))[0]?.other, "@sam");
  void supplier;
});

test("signing in delivers held gifts once, with a new eSIM", async () => {
  const store = new MemoryStore();
  const { supplier, calls } = fakeSupplier();
  await holdGift(gift(7n, "sam"), "sam", { store });
  await holdGift(gift(8n, "sam", 5, 0), "sam", { store });

  const first = await claimGifts({ handle: "sam", subject: "x1", wallet: WALLET }, { store, supplier });
  assert.deepEqual(first, { state: "ok", wallet: WALLET, delivered: 2, usd: 15, waiting: 0, newSim: true, opensAt: null });
  assert.equal(calls.provision, 1);
  assert.deepEqual(calls.fund, [8.5, 4.25]);
  assert.ok(await getSim(store, WALLET));

  const again = await claimGifts({ handle: "sam", subject: "x1", wallet: WALLET }, { store, supplier });
  assert.deepEqual(again, { state: "ok", wallet: WALLET, delivered: 0, usd: 0, waiting: 0, newSim: false, opensAt: null });
  assert.deepEqual(calls.fund, [8.5, 4.25]);

  const acts = await getActivity(store, WALLET);
  assert.equal(acts.filter((a) => a.type === "gift_in").length, 2);
  // the sender's list still shows one line per gift
  assert.equal((await getActivity(store, PAYER)).filter((a) => a.type === "gift_out").length, 2);
});

test("a gift that fails at the supplier stays held for the next try", async () => {
  const store = new MemoryStore();
  await holdGift(gift(7n, "sam"), "sam", { store });
  const bad = fakeSupplier({ failFund: 402 });
  const r = await claimGifts({ handle: "sam", subject: "x1", wallet: WALLET }, { store, supplier: bad.supplier });
  assert.deepEqual(r, { state: "ok", wallet: WALLET, delivered: 0, usd: 0, waiting: 1, newSim: false, opensAt: null });

  const good = fakeSupplier();
  const r2 = await claimGifts({ handle: "sam", subject: "x1", wallet: WALLET }, { store, supplier: good.supplier });
  assert.equal(r2.state === "ok" && r2.delivered, 1);
  assert.equal(good.calls.provision, 0); // the eSIM made on the first try is reused
  assert.deepEqual(good.calls.fund, [8.5]); // and its fee is not handed out as data
  assert.equal(await store.get(payKeys.pay("c7")) !== null, true);
});

test("a different X account cannot collect a handle that was already claimed", async () => {
  const store = new MemoryStore();
  const { supplier, calls } = fakeSupplier();
  await claimGifts({ handle: "sam", subject: "x1", wallet: WALLET }, { store, supplier });
  await holdGift(gift(9n, "sam"), "sam", { store });
  const thief = await claimGifts({ handle: "sam", subject: "x2", wallet: PAYER }, { store, supplier });
  assert.deepEqual(thief, { state: "taken" });
  assert.equal(calls.provision, 0);
  assert.equal((await pendingFor(store, "sam")).length, 1);
});

const OWN = "0x3333333333333333333333333333333333333333";

test("linking a wallet moves the eSIM there, and later gifts follow it", async () => {
  const store = new MemoryStore();
  const { supplier, calls } = fakeSupplier();
  await holdGift(gift(7n, "sam"), "sam", { store });
  await claimGifts({ handle: "sam", subject: "x1", wallet: WALLET }, { store, supplier });

  assert.deepEqual(await linkWallet({ handle: "sam", subject: "x2", to: OWN }, { store }), { state: "taken" });
  assert.deepEqual(await linkWallet({ handle: "sam", subject: "x1", to: OWN }, { store }), { state: "ok", wallet: OWN });
  assert.equal(await getSim(store, WALLET), null);
  assert.equal((await getSim(store, OWN))?.iccid, "89001");
  assert.equal((await getActivity(store, OWN)).length, 1);
  // asking again changes nothing
  assert.deepEqual(await linkWallet({ handle: "sam", subject: "x1", to: OWN }, { store }), { state: "ok", wallet: OWN });

  // a new gift, claimed by signing in with X again, lands on the linked wallet's eSIM
  await holdGift(gift(8n, "sam", 5, 0), "sam", { store });
  const r = await claimGifts({ handle: "sam", subject: "x1", wallet: WALLET }, { store, supplier });
  assert.equal(r.state === "ok" && r.wallet, OWN);
  assert.equal(calls.provision, 1);
  assert.deepEqual(calls.fund, [8.5, 4.25]);
});

test("a wallet that already has an eSIM cannot take a second one", async () => {
  const store = new MemoryStore();
  const { supplier } = fakeSupplier();
  await holdGift(gift(7n, "sam"), "sam", { store });
  await claimGifts({ handle: "sam", subject: "x1", wallet: WALLET }, { store, supplier });
  await store.set(payKeys.sim(OWN), JSON.stringify({ iccid: "777", installUrl: null, qr: null, createdAt: "", paymentId: "1" }));
  assert.deepEqual(await linkWallet({ handle: "sam", subject: "x1", to: OWN }, { store }), { state: "has_sim" });
  assert.equal((await getSim(store, WALLET))?.iccid, "89001");
  assert.deepEqual(await linkWallet({ handle: "nobody", subject: "x1", to: OWN }, { store }), { state: "none" });
});

test("a note travels with its gift and shows up when the gift is opened", async () => {
  const store = new MemoryStore();
  const { supplier } = fakeSupplier();
  assert.equal(cleanNote("  safe   travels,\n see you soon  "), "safe travels, see you soon");
  assert.equal(cleanNote(" \n "), null);
  assert.equal(cleanNote("x".repeat(300))?.length, 120);

  await saveNote(store, "sam", PAYER, "Safe travels");
  await holdGift(gift(7n, "sam"), "sam", { store });
  await holdGift(gift(8n, "sam", 5, 0), "sam", { store }); // a second gift from the same sender has no note
  const held = await pendingFor(store, "sam");
  assert.equal(held[0]?.note, "Safe travels");
  assert.equal(held[1]?.note, undefined);
  assert.deepEqual(await inbox(store, "sam"), []); // not readable before the gift is claimed

  await claimGifts({ handle: "sam", subject: "x1", wallet: WALLET }, { store, supplier });
  const notes = await inbox(store, "sam");
  assert.equal(notes.length, 1);
  assert.deepEqual([notes[0]?.from, notes[0]?.note, notes[0]?.usd], [PAYER, "Safe travels", 10]);
});
