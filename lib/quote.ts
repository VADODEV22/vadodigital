// Turns supplier cost rates into what a visitor sees: prices with Vado's fee
// baked in. Raw cost rates never leave the server.
import { DEFAULT_FEE_BPS, cheapestNetwork, displayPerGbUsd, quotePacks } from "./pricing.ts";
import type { CountryRates } from "./supplier/types.ts";

export interface PublicQuote {
  iso2: string;
  source: "live" | "snapshot";
  asOf: string | null;
  cheapest: { operator: string; perGbUsd: number } | null;
  networks: { operator: string; perGbUsd: number }[];
  packs: { paidUsd: number; bestGb: number; worstGb: number }[];
}

export function publicQuote(
  rates: CountryRates,
  source: "live" | "snapshot",
  asOf: string | null,
  feeBps = DEFAULT_FEE_BPS,
): PublicQuote {
  const networks = rates.networks
    .filter((n) => n.perGbUsd > 0)
    .map((n) => ({ operator: n.operator, perGbUsd: displayPerGbUsd(n.perGbUsd, feeBps) }))
    .sort((a, b) => a.perGbUsd - b.perGbUsd);
  const cheap = cheapestNetwork(rates);
  return {
    iso2: rates.iso2,
    source,
    asOf,
    cheapest: cheap ? { operator: cheap.operator, perGbUsd: displayPerGbUsd(cheap.perGbUsd, feeBps) } : null,
    networks,
    packs: quotePacks(rates, [5, 10, 20], feeBps).map(({ paidUsd, bestGb, worstGb }) => ({ paidUsd, bestGb, worstGb })),
  };
}
