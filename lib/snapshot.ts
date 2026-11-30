// Real Citrus rates captured on 2026-11-29. Used only when no supplier key is
// configured, so the site has something true to show before the API is wired in.
import type { CountryRates } from "./supplier/types.ts";

export const SNAPSHOT_DATE = "2026-11-29";

export const SNAPSHOT: Record<string, CountryRates> = {
  NG: {
    name: "Nigeria",
    iso2: "NG",
    hasData: true,
    cheapestPerGbUsd: 1.84,
    cheapestOperator: "Etisalat",
    networks: [
      { operator: "Etisalat", perMbUsd: 0.0018, perGbUsd: 1.84 },
      { operator: "Glo Mobile", perMbUsd: 0.0018, perGbUsd: 1.84 },
      { operator: "Airtel Nigeria", perMbUsd: 0.0054, perGbUsd: 5.52 },
      { operator: "MTN Nigeria", perMbUsd: 0.0054, perGbUsd: 5.52 },
    ],
  },
};
