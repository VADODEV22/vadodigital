import { test } from "node:test";
import assert from "node:assert/strict";
import { createToken, issuedAtIsFresh, readToken, signInMessage } from "./session.ts";

const env = { CITRUS_API_KEY: "rsk_test_key" };
const W = "0xAaAaaaAAaaaAAaAAaAaaaaAAAAAaAaaaAaAaaAA1";

test("a token round-trips to the lowercased wallet", () => {
  const t = createToken(W, env, 1000)!;
  assert.equal(readToken(t, env, 2000), W.toLowerCase());
});

test("tampered, expired, foreign and missing tokens are rejected", () => {
  const t = createToken(W, env, 1000)!;
  const [w, exp, sig] = t.split(".");
  assert.equal(readToken(`0x${"b".repeat(40)}.${exp}.${sig}`, env, 2000), null, "wallet swapped");
  assert.equal(readToken(`${w}.${Number(exp) + 999999}.${sig}`, env, 2000), null, "expiry extended");
  assert.equal(readToken(t, env, Number(exp) + 1), null, "expired");
  assert.equal(readToken(t, { CITRUS_API_KEY: "other" }, 2000), null, "signed with another secret");
  assert.equal(readToken(undefined, env), null);
  assert.equal(readToken("garbage", env), null);
  assert.equal(createToken(W, {}), null, "no secret configured");
});

test("sign-in message names the wallet and time, and old ones are stale", () => {
  const m = signInMessage(W, 0);
  assert.ok(m.includes(W.toLowerCase()) && m.includes("1970-01-01T00:00:00.000Z"));
  assert.equal(issuedAtIsFresh(1000, 1000 + 4 * 60_000), true);
  assert.equal(issuedAtIsFresh(1000, 1000 + 6 * 60_000), false);
  assert.equal(issuedAtIsFresh(Number.NaN), false);
});
