import { test } from "node:test";
import assert from "node:assert/strict";
import {
  cheapestNetwork, creditCents, creditUsd, displayPerGbUsd, estimateGb,
  dataText, feeUnits, needsRefill, priceBand, quotePacks,
} from "./pricing.ts";
import type { CountryRates } from "./supplier/types.ts";

const USD = 1_000_000n;

// Real Citrus rates for Nigeria, 2026-11-29.
const nigeria: CountryRates = {
  name: "Nigeria", iso2: "NG", hasData: true, cheapestPerGbUsd: 1.84, cheapestOperator: "Etisalat",
  networks: [
    { operator: "Etisalat", perMbUsd: 0.0018, perGbUsd: 1.84 },
    { operator: "Glo Mobile", perMbUsd: 0.0018, perGbUsd: 1.84 },
    { operator: "Airtel Nigeria", perMbUsd: 0.0054, perGbUsd: 5.52 },
    { operator: "MTN Nigeria", perMbUsd: 0.0054, perGbUsd: 5.52 },
  ],
};

test("a $10 top-up at 15% credits $8.50", () => {
  assert.equal(creditCents(10n * USD), 850);
  assert.equal(creditUsd(10n * USD), 8.5);
  assert.equal(feeUnits(10n * USD), 1_500_000n);
});

test("credit rounds down and fee + credit always equals what was paid", () => {
  for (const paid of [1n, 9_999n, 2_000_001n, 3_333_333n, 10n * USD, 123_456_789n]) {
    const credit = BigInt(creditCents(paid)) * 10_000n;
    assert.equal(credit + feeUnits(paid), paid);
    assert.ok(credit * 10_000n <= paid * 8_500n, "credit never exceeds 85% of payment");
  }
});

test("zero fee passes the whole payment through", () => {
  assert.equal(creditUsd(10n * USD, 0), 10);
});

test("bad fee values are rejected", () => {
  assert.throws(() => creditCents(USD, 10_000));
  assert.throws(() => creditCents(USD, -1));
  assert.throws(() => creditCents(USD, 12.5));
  assert.throws(() => creditCents(-1n));
});

test("displayed rate bakes the fee in and rounds up", () => {
  assert.equal(displayPerGbUsd(1.84), 2.17); // 1.84 / 0.85 = 2.1647
  assert.equal(displayPerGbUsd(5.52), 6.5); // 6.494
  assert.equal(displayPerGbUsd(1.7), 2); // exactly 2.00, no float drift upward
});

test("a user paying the displayed rate never gets more data than we paid for", () => {
  for (const cost of [0.5, 1.84, 3.33, 5.52, 12]) {
    const shown = displayPerGbUsd(cost);
    const paidUnits = BigInt(Math.round(shown * 100)) * 10_000n;
    assert.ok(creditUsd(paidUnits) >= cost - 0.011, `1 GB at shown price covers cost for ${cost}`);
  }
});

test("GB estimate for $10 in Nigeria", () => {
  assert.equal(estimateGb(10n * USD, 1.84), 4.61); // 8.50 / 1.84 = 4.619
  assert.equal(estimateGb(10n * USD, 5.52), 1.53);
  assert.equal(estimateGb(10n * USD, 0), 0);
});

test("cheapest network and pack quotes", () => {
  assert.equal(cheapestNetwork(nigeria)?.perGbUsd, 1.84);
  const packs = quotePacks(nigeria);
  assert.deepEqual(packs.map((p) => p.paidUsd), [5, 10, 20]);
  assert.equal(packs[1]?.bestGb, 4.61);
  assert.equal(packs[1]?.worstGb, 1.53);
  assert.equal(packs[1]?.cheapestOperator, "Etisalat");
  assert.equal(cheapestNetwork({ ...nigeria, networks: [] }), null);
});

test("refill triggers at or below the threshold", () => {
  assert.equal(needsRefill(1.2), false);
  assert.equal(needsRefill(1.0), true);
  assert.equal(needsRefill(0.3), true);
});

test("very expensive countries are flagged, ordinary ones are not", () => {
  assert.equal(priceBand(1.03), "ok");
  assert.equal(priceBand(9.99), "ok");
  assert.equal(priceBand(10), "pricey");
  assert.equal(priceBand(49.44), "pricey");
  assert.equal(priceBand(446.38), "extreme");
});

test("small amounts of data read in MB, not as 0.0 GB", () => {
  assert.equal(dataText(19.4), "19 GB");
  assert.equal(dataText(9.71), "9.7 GB");
  assert.equal(dataText(0.202), "200 MB");
  assert.equal(dataText(0.0224), "20 MB");
  assert.equal(dataText(0.004), "4 MB");
});
