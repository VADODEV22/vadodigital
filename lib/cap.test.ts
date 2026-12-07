import assert from "node:assert/strict";
import { test } from "node:test";
import { capped, checkCap, resumeToday, setCap, sweepCaps } from "./cap.ts";
import { keys } from "./fulfil.ts";
import { MemoryStore } from "./store.ts";
import type { Supplier } from "./supplier/types.ts";

const W = "0x1111111111111111111111111111111111111111";

function setup(opts: { failEnable?: boolean } = {}) {
  const store = new MemoryStore();
  const state = { charged: 2, enabled: true, calls: [] as boolean[], day: "2026-12-07" };
  const supplier = {
    async getSim() { return { iccid: "8900", balanceUsd: 20, chargedUsd: state.charged, raw: null }; },
    async setEnabled(_i: string, on: boolean) {
      if (opts.failEnable) throw new Error("supplier down");
      state.enabled = on; state.calls.push(on);
    },
  } as unknown as Supplier;
  const deps = { store, supplier, now: () => new Date(`${state.day}T12:00:00Z`) };
  return { store, state, deps };
}
const withSim = (store: MemoryStore) => store.set(keys.sim(W), JSON.stringify({ iccid: "8900", installUrl: null, qr: null, createdAt: "", paymentId: "1" }));

test("data pauses once today's spend reaches the cap, and not before", async () => {
  const { store, state, deps } = setup();
  await withSim(store);
  // usage before the cap was set doesn't count against today
  assert.deepEqual(await setCap(W, 3, deps), { usd: 3, spentUsd: 0, paused: false });
  assert.deepEqual(await capped(store), [W]);

  state.charged = 2 + 1.7; // $2.00 shown
  assert.deepEqual(await checkCap(W, deps), { usd: 3, spentUsd: 2, paused: false });
  assert.deepEqual(state.calls, []);

  state.charged = 2 + 2.6; // $3.05 shown
  assert.deepEqual(await checkCap(W, deps), { usd: 3, spentUsd: 3.05, paused: true });
  await checkCap(W, deps); // checking again doesn't pause twice
  assert.deepEqual(state.calls, [false]);
});

test("data comes back the next day and the count starts again", async () => {
  const { store, state, deps } = setup();
  await withSim(store);
  await setCap(W, 1, deps);
  state.charged = 3;
  assert.equal((await checkCap(W, deps))?.paused, true);

  state.day = "2026-12-08";
  assert.deepEqual(await checkCap(W, deps), { usd: 1, spentUsd: 0, paused: false });
  assert.deepEqual(state.calls, [false, true]);
});

test("carrying on today resumes data and holds off the cap until tomorrow", async () => {
  const { store, state, deps } = setup();
  await withSim(store);
  await setCap(W, 1, deps);
  state.charged = 3;
  await checkCap(W, deps);

  assert.equal((await resumeToday(W, deps))?.paused, false);
  state.charged = 9;
  assert.equal((await checkCap(W, deps))?.paused, false);
  assert.deepEqual(state.calls, [false, true]);

  state.day = "2026-12-08";
  await checkCap(W, deps);
  state.charged = 9 + 0.9; // $1.05 shown on the new day
  assert.equal((await checkCap(W, deps))?.paused, true);
});

test("raising or removing the cap brings paused data back", async () => {
  const { store, state, deps } = setup();
  await withSim(store);
  await setCap(W, 1, deps);
  state.charged = 3; // $1.17 shown
  await checkCap(W, deps);
  assert.equal((await setCap(W, 5, deps))?.paused, false);

  state.charged = 9;
  assert.equal((await checkCap(W, deps))?.paused, true);
  assert.equal(await setCap(W, null, deps), null);
  assert.equal(state.enabled, true);
  assert.deepEqual(await capped(store), []);
  assert.equal(await checkCap(W, deps), null);
});

test("if the supplier can't be reached nothing is recorded, so the next check tries again", async () => {
  const bad = setup({ failEnable: true });
  await withSim(bad.store);
  await setCap(W, 1, bad.deps);
  bad.state.charged = 3;
  await assert.rejects(checkCap(W, bad.deps));
  // the sweep swallows it and carries on
  assert.deepEqual(await sweepCaps(bad.deps), { checked: 1, paused: 0 });
  assert.equal(await setCap(W, 2 as 1, bad.deps).catch(() => "refused"), "refused");
});
