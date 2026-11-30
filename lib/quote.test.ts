import { test } from "node:test";
import assert from "node:assert/strict";
import { publicQuote } from "./quote.ts";
import { SNAPSHOT } from "./snapshot.ts";
import { COUNTRY_CODES, isCountryCode } from "./countries.ts";

test("public quote shows fee-inclusive prices, cheapest first, and no raw cost", () => {
  const q = publicQuote(SNAPSHOT.NG!, "snapshot", "2026-11-29");
  assert.equal(q.cheapest?.perGbUsd, 2.17);
  assert.equal(q.networks[0]?.perGbUsd, 2.17);
  assert.equal(q.networks.at(-1)?.perGbUsd, 6.5);
  assert.ok(!JSON.stringify(q).includes("1.84"), "cost rate must not leak");
  assert.ok(!JSON.stringify(q).includes("perMbUsd"));
  assert.deepEqual(q.packs.map((p) => p.paidUsd), [5, 10, 20]);
  assert.ok(q.packs[1]!.bestGb > q.packs[1]!.worstGb);
});

test("country codes are unique two-letter codes", () => {
  assert.equal(new Set(COUNTRY_CODES).size, COUNTRY_CODES.length);
  assert.ok(COUNTRY_CODES.every((c) => /^[A-Z]{2}$/.test(c)));
  assert.ok(isCountryCode("ng") && isCountryCode("US") && !isCountryCode("ZZ"));
});
