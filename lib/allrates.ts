// The cheapest fee-inclusive price per GB in every country we cover.
import { displayPerGbUsd } from "./pricing.ts";
import { SNAPSHOT, SNAPSHOT_DATE } from "./snapshot.ts";
import { CitrusSupplier } from "./supplier/citrus.ts";

export interface AllRates {
  source: "live" | "snapshot";
  asOf: string;
  prices: Record<string, number>;
}

const TTL_MS = 60 * 60 * 1000;
let cached: { at: number; body: AllRates } | null = null;

/** Null when the supplier can't be reached and nothing is cached yet. */
export async function allRates(): Promise<AllRates | null> {
  const key = process.env.CITRUS_API_KEY;
  if (!key) {
    const prices: Record<string, number> = {};
    for (const c of Object.values(SNAPSHOT)) {
      if (c.cheapestPerGbUsd) prices[c.iso2] = displayPerGbUsd(c.cheapestPerGbUsd);
    }
    return { source: "snapshot", asOf: SNAPSHOT_DATE, prices };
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
      // keep serving the last good copy
    }
  }
  return cached?.body ?? null;
}

/** How many countries to claim, rounded down so the claim is never too big. Null if unknown. */
export async function coverageClaim(): Promise<string | null> {
  const all = await allRates().catch(() => null);
  if (!all || all.source !== "live") return null;
  const n = Object.keys(all.prices).length;
  return n >= 20 ? `${Math.floor(n / 10) * 10}+` : null;
}
