import { test } from "node:test";
import assert from "node:assert/strict";
import { roamingNumbers } from "./roaming.ts";

test("counts only days with real use, and never shows a negative saving", () => {
  const r = roamingNumbers([{ d: "2026-12-01", usd: 1.5 }, { d: "2026-12-02", usd: 0 }, { d: "2026-12-03", usd: 2.5 }]);
  assert.deepEqual(r, { days: 2, vado: 4, roaming: 24, saved: 20 });
  assert.equal(roamingNumbers([{ d: "2026-12-01", usd: 30 }]).saved, 0);
  assert.equal(roamingNumbers([]).days, 0);
});
