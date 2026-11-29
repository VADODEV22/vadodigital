import { test } from "node:test";
import assert from "node:assert/strict";
import { CitrusSupplier } from "./citrus.ts";
import { SupplierError } from "./types.ts";

interface Call { url: string; init: RequestInit | undefined }

function mock(status: number, body: unknown, headers: Record<string, string> = {}) {
  const calls: Call[] = [];
  const fetchImpl = async (url: string, init?: RequestInit) => {
    calls.push({ url, init });
    return new Response(typeof body === "string" ? body : JSON.stringify(body), { status, headers });
  };
  return { calls, supplier: new CitrusSupplier({ apiKey: "rsk_test", fetch: fetchImpl }) };
}

test("fund posts { amount } with a Bearer key", async () => {
  const { calls, supplier } = mock(200, {});
  await supplier.fund("8944000000000000001", 1.75);
  assert.equal(calls[0]?.url, "https://citrusmobile.com/api/v2/reseller/esim/8944000000000000001/fund");
  assert.equal(calls[0]?.init?.method, "POST");
  const h = calls[0]?.init?.headers as Record<string, string>;
  assert.equal(h.Authorization, "Bearer rsk_test");
  assert.equal(calls[0]?.init?.body, JSON.stringify({ amount: 1.75 }));
});

test("fund rejects zero and negative amounts before calling out", async () => {
  const { calls, supplier } = mock(200, {});
  await assert.rejects(() => supplier.fund("1", 0));
  await assert.rejects(() => supplier.fund("1", -5));
  assert.equal(calls.length, 0);
});

test("rates parse the real Citrus shape", async () => {
  const real = {
    total_countries: 1, discount: "10% off retail rates",
    countries: [{
      name: "Nigeria", iso2: "NG", iso3: "NGA", continent: "Africa", has_data: true,
      cheapest_per_gb_usd: 1.84, cheapest_operator: "Etisalat",
      networks: [
        { operator: "Etisalat", per_mb_usd: 0.0018, per_gb_usd: 1.84 },
        { operator: "MTN Nigeria", per_mb_usd: 0.0054, per_gb_usd: 5.52 },
      ],
    }],
  };
  const { calls, supplier } = mock(200, real);
  const rates = await supplier.getRates("ng");
  assert.equal(calls[0]?.url, "https://citrusmobile.com/api/v2/reseller/rates?country=NG");
  assert.equal(rates.length, 1);
  assert.equal(rates[0]?.iso2, "NG");
  assert.equal(rates[0]?.cheapestPerGbUsd, 1.84);
  assert.equal(rates[0]?.networks[1]?.operator, "MTN Nigeria");
  assert.equal(rates[0]?.networks[1]?.perGbUsd, 5.52);
});

test("rates tolerate an empty or odd response", async () => {
  assert.deepEqual(await mock(200, {}).supplier.getRates(), []);
  assert.deepEqual(await mock(200, { countries: "nope" }).supplier.getRates(), []);
});

test("provision finds the ICCID, QR and install link wherever they sit", async () => {
  const { calls, supplier } = mock(201, {
    esim: {
      iccid: "8944123412341234567",
      qr_code: "data:image/png;base64,AAAA",
      install: { ios_url: "https://esimsetup.apple.com/esim_qrcode_provisioning?carddata=LPA:1$x$y" },
    },
  });
  const sim = await supplier.provision({ label: "Vado test", reference: "pay_1" });
  assert.equal(sim.iccid, "8944123412341234567");
  assert.equal(sim.qrDataUrl, "data:image/png;base64,AAAA");
  assert.ok(sim.iosInstallUrl?.startsWith("https://esimsetup.apple.com/"));
  assert.equal(calls[0]?.init?.body, JSON.stringify({ end_user_reference: "pay_1", label: "Vado test" }));
});

test("provision fails loudly when there is no ICCID", async () => {
  await assert.rejects(() => mock(201, { ok: true }).supplier.provision(), SupplierError);
});

test("getSim reads balance and charges", async () => {
  const { supplier } = mock(200, { iccid: "8944", wallet_balance_usd: 1.2, total_data_charged_usd: 0.54 });
  const s = await supplier.getSim("8944");
  assert.equal(s.balanceUsd, 1.2);
  assert.equal(s.chargedUsd, 0.54);
});

test("errors carry status and retry-after", async () => {
  const { supplier } = mock(429, "slow down", { "retry-after": "12" });
  await assert.rejects(() => supplier.getSim("8944"), (e: unknown) => {
    assert.ok(e instanceof SupplierError);
    assert.equal(e.status, 429);
    assert.equal(e.retryAfterSec, 12);
    return true;
  });
});

test("enable and disable hit the right paths", async () => {
  const { calls, supplier } = mock(200, {});
  await supplier.setEnabled("8944", false);
  await supplier.setEnabled("8944", true);
  assert.ok(calls[0]?.url.endsWith("/esim/8944/disable"));
  assert.ok(calls[1]?.url.endsWith("/esim/8944/enable"));
});

test("a missing API key is refused", () => {
  assert.throws(() => new CitrusSupplier({ apiKey: "" }));
});
