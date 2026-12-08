import assert from "node:assert/strict";
import { test } from "node:test";
import { MemoryStore } from "./store.ts";
import { VDX, awardPayment, bindReferrer, board, cleanCode, codeOf, myCode, recordGift, rewardsFor } from "./rewards.ts";
import { HOLDER_FEE_BPS, feeBpsFor, tierFor, vdConfig, vdTier } from "./vd.ts";
import { DEFAULT_FEE_BPS } from "./pricing.ts";

const A = "0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
const B = "0xbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb";
const C = "0xcccccccccccccccccccccccccccccccccccccccc";
const none = async () => 0;

test("invite codes are stable and point back to the wallet", async () => {
  const s = new MemoryStore();
  const code = await myCode(s, A);
  assert.equal(code, codeOf(A));
  assert.equal(cleanCode(code.toUpperCase()), code);
  assert.equal(cleanCode("nope"), null);
  assert.equal(await myCode(s, A.toUpperCase().replace("0X", "0x")), code);
});

test("a friend can only be bound once, never to themselves, and only before paying", async () => {
  const s = new MemoryStore();
  const code = await myCode(s, A);
  assert.equal(await bindReferrer(s, A, code, false), "self");
  assert.equal(await bindReferrer(s, B, "00000000", false), "unknown");
  assert.equal(await bindReferrer(s, C, code, true), "existing");
  assert.equal(await bindReferrer(s, B, code, false), "ok");
  const other = await myCode(s, C);
  assert.equal(await bindReferrer(s, B, other, false), "taken");
});

test("spending earns VDX once per payment", async () => {
  const s = new MemoryStore();
  const ev = { pid: "1", payer: A, recipient: A, usd: 10, self: true };
  assert.deepEqual(await awardPayment(s, ev, none), [{ wallet: A, vdx: 100, why: "spend" }]);
  assert.deepEqual(await awardPayment(s, ev, none), []);
  assert.equal((await rewardsFor(s, A)).vdx, 100);
});

test("a gift earns the sender the points", async () => {
  const s = new MemoryStore();
  await awardPayment(s, { pid: "2", payer: A, recipient: B, usd: 5, self: false }, none);
  assert.equal((await rewardsFor(s, A)).vdx, 50);
  assert.equal((await rewardsFor(s, B)).vdx, 0);
});

test("a friend's first paid top-up pays both sides once, with the holder multiplier", async () => {
  const s = new MemoryStore();
  await bindReferrer(s, B, await myCode(s, A), false);
  const tier = async (w: string) => (w === A ? 2 : 0);
  const got = await awardPayment(s, { pid: "3", payer: B, recipient: B, usd: 10, self: true }, tier);
  assert.deepEqual(got.map((g) => [g.wallet, g.vdx, g.why]), [[B, 100, "spend"], [A, 375, "referral"], [B, 50, "welcome"]]);
  const again = await awardPayment(s, { pid: "4", payer: B, recipient: B, usd: 10, self: true }, tier);
  assert.deepEqual(again.map((g) => g.why), ["spend"]);
  assert.equal((await rewardsFor(s, A)).referrals, 1);
});

test("referral rewards stop at the cap", async () => {
  const s = new MemoryStore();
  const code = await myCode(s, A);
  await s.set(`ref:count:${A}`, String(VDX.MAX_REFERRALS));
  await bindReferrer(s, B, code, false);
  const got = await awardPayment(s, { pid: "5", payer: B, recipient: B, usd: 1, self: true }, none);
  assert.deepEqual(got.map((g) => g.why), ["spend"]);
});

test("the board ranks givers and counts each gift once", async () => {
  const s = new MemoryStore();
  await recordGift(s, "g1", A, 5);
  await recordGift(s, "g1", A, 5);
  await recordGift(s, "g2", B, 12);
  await recordGift(s, "g3", A, 10);
  assert.deepEqual(await board(s), [{ wallet: A, cents: 1500 }, { wallet: B, cents: 1200 }]);
  assert.equal((await rewardsFor(s, A)).gaveUsd, 15);
});

test("holder checks stay off until the token is set", async () => {
  assert.equal(vdConfig({}), null);
  assert.equal(vdConfig({ VD_TOKEN: A }), null);
  const cfg = vdConfig({ VD_TOKEN: A, VD_HOLD_MIN: "1000", VD_HOLD_HIGH: "10000" })!;
  assert.equal(tierFor(999, cfg), 0);
  assert.equal(tierFor(1000, cfg), 1);
  assert.equal(tierFor(10000, cfg), 2);
  assert.equal(feeBpsFor(0), DEFAULT_FEE_BPS);
  assert.equal(feeBpsFor(1), HOLDER_FEE_BPS);
  assert.equal(await vdTier(null, B, {}, async () => 1e9), 0);
});

test("holder tier is read from the chain and cached", async () => {
  const s = new MemoryStore();
  const env = { VD_TOKEN: A, VD_HOLD_MIN: "1000" };
  let reads = 0;
  const read = async () => { reads++; return 5000; };
  assert.equal(await vdTier(s, B, env, read), 1);
  assert.equal(await vdTier(s, B, env, read), 1);
  assert.equal(reads, 1);
  assert.equal(await vdTier(s, C, env, async () => { throw new Error("rpc down"); }), 0);
});
