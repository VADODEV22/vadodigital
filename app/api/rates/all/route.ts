import { NextResponse } from "next/server";
import { displayPerGbUsd } from "../../../../lib/pricing.ts";
import { SNAPSHOT, SNAPSHOT_DATE } from "../../../../lib/snapshot.ts";
import { CitrusSupplier } from "../../../../lib/supplier/citrus.ts";

export const runtime = "nodejs";

// The cheapest fee-inclusive price per GB in every country we cover, for the map.
interface AllRates {
  source: "live" | "snapshot";
  asOf: string;
  prices: Record<string, number>;
}

const TTL_MS = 60 * 60 * 1000;
let cached: { at: number; body: AllRates } | null = null;

export async function GET() {
  const key = process.env.CITRUS_API_KEY;
  if (!key) {
    const prices: Record<string, number> = {};
    for (const c of Object.values(SNAPSHOT)) {
      if (c.cheapestPerGbUsd) prices[c.iso2] = displayPerGbUsd(c.cheapestPerGbUsd);
    }
    return NextResponse.json({ source: "snapshot", asOf: SNAPSHOT_DATE, prices } satisfies AllRates);
  }

  if (!cached || Date.now() - cached.at > TTL_MS) {
    try {
      const rates = await new CitrusSupplier({ apiKey: key }).getRates();
      const prices: Record<string, number> = {};
      for (const c of rates) {
        const cheapest = c.networks.map((n) => n.perGbUsd).filter((p) => p > 0).sort((a, b) => a - b)[0];
        if (c.hasData && cheapest && /^[A-Z]{2}$/.test(c.iso2)) prices[c.iso2] = displayPerGbUsd(cheapest);
      }
      cached = { at: Date.now(), body: { source: "live", asOf: new Date().toISOString().slice(0, 10), prices } };
    } catch {
      if (!cached) return NextResponse.json({ error: "supplier_unavailable" }, { status: 502 });
    }
  }
  return NextResponse.json(cached!.body, {
    headers: { "Cache-Control": "public, s-maxage=3600, stale-while-revalidate=600" },
  });
}
