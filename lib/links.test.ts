import { test } from "node:test";
import assert from "node:assert/strict";
import { KIND, type PaymentEvent } from "./fulfil.ts";
import { claimGifts, cleanOpensAt, handleFor, holdGift, openDueGifts, pendingTotal, saveOpensAt } from "./gifts.ts";
import { cleanCode, linkAddress, linkName, newCode, registerLink } from "./links.ts";
import { MemoryStore } from "./store.ts";
import type { Supplier } from "./supplier/types.ts";

const USD = 1_000_000n;
const PAYER = "0x1111111111111111111111111111111111111111";
const ME = "0x2222222222222222222222222222222222222222";

function sup() {
  const funded: number[] = [];
  const s: Supplier = {
    name: "mock",
    async provision() { return { iccid: "8944", iosInstallUrl: "https://esimsetup.apple.com/x", qrDataUrl: "data:,", raw: {} }; },
    async fund(_i, usd) { funded.push(usd); },
    async getSim(iccid) { return { iccid, balanceUsd: 0, chargedUsd: 0, raw: {} }; },
    async setEnabled() {},
    async getRates() { return []; },
    async getAccountBalanceUsd() { return 10; },
  };
  return { s, funded };
}
const pay = (id: bigint, to: string): PaymentEvent => ({ id, payer: PAYER, recipient: to, kind: KIND.Drop, amountUnits: 5n * USD, simFeeUnits: 3n * USD, txHash: "0xt" });

test("claim codes are long, random and map to a fixed address", async () => {
  const a = newCode(), b = newCode();
  assert.equal(a.length, 14);
  assert.notEqual(a, b);
  assert.equal(cleanCode(a), a);
  assert.equal(cleanCode("short"), null);
  const store = new MemoryStore();
  const addr = await registerLink(store, a);
  assert.equal(addr, linkAddress(a));
  assert.equal(await handleFor(store, addr), linkName(a));
});

test("a link gift goes to whoever opens it first, and nobody else", async () => {
  const store = new MemoryStore(); const { s, funded } = sup();
  const code = newCode(); const name = linkName(code);
  await registerLink(store, code);
  await holdGift(pay(7n, linkAddress(code)), name, { store });
  const r = await claimGifts({ handle: name, subject: "did:privy:me", wallet: ME }, { store, supplier: s });
  assert.equal(r.state, "ok");
  assert.equal(funded.length, 1);
  const other = await claimGifts({ handle: name, subject: "did:privy:someone", wallet: PAYER }, { store, supplier: s });
  assert.equal(other.state, "taken");
});

test("gift times must be in the future and within a year", () => {
  const now = new Date("2026-12-09T10:00:00Z");
  assert.equal(cleanOpensAt("2026-12-25T09:00:00Z", now), "2026-12-25T09:00:00.000Z");
  assert.equal(cleanOpensAt("2026-12-01T09:00:00Z", now), null);
  assert.equal(cleanOpensAt("2028-12-01T09:00:00Z", now), null);
  assert.equal(cleanOpensAt("nope", now), null);
});

test("a timed gift waits, then opens on time for an owner who already signed in", async () => {
  const store = new MemoryStore(); const { s, funded } = sup();
  let now = new Date("2026-12-09T10:00:00Z");
  const clock = { now: () => now };
  await saveOpensAt(store, "maya", PAYER, "2026-12-25T09:00:00.000Z");
  await holdGift(pay(8n, "0xabc"), "maya", { store, ...clock });
  const early = await claimGifts({ handle: "maya", subject: "x1", wallet: ME }, { store, supplier: s, ...clock });
  assert.ok(early.state === "ok" && early.delivered === 0 && early.opensAt === "2026-12-25T09:00:00.000Z");
  assert.equal(funded.length, 0);
  assert.equal((await pendingTotal(store, "maya")).count, 1);
  assert.equal(await openDueGifts({ store, supplier: s, ...clock }), 0);
  now = new Date("2026-12-25T09:05:00Z");
  assert.equal(await openDueGifts({ store, supplier: s, ...clock }), 1);
  assert.equal(funded.length, 1);
});
