import assert from "node:assert/strict";
import { test } from "node:test";
import { MemoryStore } from "./store.ts";
import { addSub, checkAlert, removeSub, subsOf, sweepAlerts, vapid, validSub, type AlertDeps, type PushSub } from "./alerts.ts";
import { visit } from "./passport.ts";

const W = "0x1111111111111111111111111111111111111111";
const sub = (n: number): PushSub => ({ endpoint: `https://push.example/${n}`, keys: { p256dh: "p", auth: "a" } });

function setup(bal: number | null, opts: { auto?: boolean; gone?: boolean } = {}) {
  const store = new MemoryStore();
  const state = { bal, sent: [] as string[] };
  const d: AlertDeps = {
    store,
    balance: async () => state.bal,
    shown: (u) => u / 0.85,
    autoOn: async () => Boolean(opts.auto),
    send: async (s, m) => { state.sent.push(`${s.endpoint} ${m.body}`); return opts.gone ? "gone" : "ok"; },
  };
  return { store, state, d };
}

test("push keys are made once and kept", async () => {
  const s = new MemoryStore();
  let made = 0;
  const make = () => ({ publicKey: `pub${++made}`, privateKey: "priv" });
  assert.equal((await vapid(s, make)).publicKey, "pub1");
  assert.equal((await vapid(s, make)).publicKey, "pub1");
  assert.equal(made, 1);
});

test("only real push subscriptions are accepted", () => {
  assert.equal(validSub(sub(1)), true);
  assert.equal(validSub({ endpoint: "http://x", keys: { p256dh: "p", auth: "a" } }), false);
  assert.equal(validSub({ endpoint: "https://x" }), false);
});

test("devices are kept per wallet, newest first, with no repeats", async () => {
  const s = new MemoryStore();
  await addSub(s, W, sub(1));
  await addSub(s, W, sub(2));
  await addSub(s, W, sub(1));
  assert.deepEqual((await subsOf(s, W)).map((x) => x.endpoint), [sub(1).endpoint, sub(2).endpoint]);
  await removeSub(s, W, sub(1).endpoint);
  assert.equal((await subsOf(s, W)).length, 1);
  await removeSub(s, W);
  assert.equal((await subsOf(s, W)).length, 0);
});

test("one alert per dip under the line, and again after a top-up", async () => {
  const { store, state, d } = setup(0.68);
  await addSub(store, W, sub(1));
  assert.equal(await checkAlert(W, d), "sent");
  assert.match(state.sent[0]!, /\$0\.80 left/);
  assert.equal(await checkAlert(W, d), "already");
  state.bal = 9;
  assert.equal(await checkAlert(W, d), "fine");
  state.bal = 0.5;
  assert.equal(await checkAlert(W, d), "sent");
  assert.equal(state.sent.length, 2);
});

test("auto top-up wallets aren't alerted, and dead devices are dropped", async () => {
  const a = setup(0.2, { auto: true });
  await addSub(a.store, W, sub(1));
  assert.equal(await checkAlert(W, a.d), "auto");
  const g = setup(0.2, { gone: true });
  await addSub(g.store, W, sub(1));
  assert.equal(await checkAlert(W, g.d), "error");
  assert.equal((await subsOf(g.store, W)).length, 0);
  assert.deepEqual(await sweepAlerts(g.d), {});
});

test("a passport stamp needs data used while you're in that country", async () => {
  const s = new MemoryStore();
  assert.equal((await visit(s, W, "US", 0)).fresh, null);
  assert.equal((await visit(s, W, "US", 0)).fresh, null);
  assert.equal((await visit(s, W, "US", 1.2)).fresh, "US");
  assert.equal((await visit(s, W, "US", 2)).fresh, null);
  assert.equal((await visit(s, W, "FR", 2)).fresh, null);
  const r = await visit(s, W, "FR", 2.6);
  assert.equal(r.fresh, "FR");
  assert.deepEqual(r.passport.stamps.map((x) => x.c), ["US", "FR"]);
  assert.equal((await visit(s, W, "JP", null)).fresh, null);
});

test("a first look stamps the country if the eSIM has been used", async () => {
  const s = new MemoryStore();
  assert.equal((await visit(s, W, "JP", 3)).fresh, "JP");
});
