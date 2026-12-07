// Vado's money maths. All on-chain amounts are bigint token units
// (USDG has 6 decimals, so 1 USDG = 1_000_000n).

import type { CountryRates, NetworkRate } from "./supplier/types.ts";

export const TOKEN_DECIMALS = 6;
export const UNITS_PER_USD = 1_000_000n;

/** Vado's cut of every top-up, in basis points. 1500 = 15%. */
export const DEFAULT_FEE_BPS = 1500;

/** Refill before the SIM runs dry, because supplier charges arrive minutes late. */
export const LOW_BALANCE_USD = 1.0;

function checkFee(feeBps: number): void {
  if (!Number.isInteger(feeBps) || feeBps < 0 || feeBps >= 10_000) {
    throw new Error("feeBps must be an integer from 0 to 9999");
  }
}

/**
 * How much supplier credit (in whole cents) a payment buys after Vado's fee.
 * Rounds down, so rounding never costs Vado money.
 */
export function creditCents(paidUnits: bigint, feeBps = DEFAULT_FEE_BPS): number {
  checkFee(feeBps);
  if (paidUnits < 0n) throw new Error("paidUnits cannot be negative");
  const afterFee = (paidUnits * BigInt(10_000 - feeBps)) / 10_000n;
  return Number(afterFee / 10_000n); // 1 cent = 10_000 units
}

export function creditUsd(paidUnits: bigint, feeBps = DEFAULT_FEE_BPS): number {
  return creditCents(paidUnits, feeBps) / 100;
}

/** What Vado keeps from a payment, in token units. */
export function feeUnits(paidUnits: bigint, feeBps = DEFAULT_FEE_BPS): bigint {
  return paidUnits - BigInt(creditCents(paidUnits, feeBps)) * 10_000n;
}

/** The per-GB price to show a user, with the fee baked in. Rounds up to a cent. */
export function displayPerGbUsd(costPerGbUsd: number, feeBps = DEFAULT_FEE_BPS): number {
  checkFee(feeBps);
  return Math.ceil((costPerGbUsd / (1 - feeBps / 10_000)) * 100 - 1e-9) / 100;
}

/** Roughly how many GB a payment buys on a network that costs `costPerGbUsd`. */
export function estimateGb(paidUnits: bigint, costPerGbUsd: number, feeBps = DEFAULT_FEE_BPS): number {
  if (!(costPerGbUsd > 0)) return 0;
  return Math.floor((creditUsd(paidUnits, feeBps) / costPerGbUsd) * 100) / 100;
}

export function cheapestNetwork(country: CountryRates): NetworkRate | null {
  const usable = country.networks.filter((n) => n.perGbUsd > 0);
  if (usable.length === 0) return null;
  return usable.reduce((a, b) => (b.perGbUsd < a.perGbUsd ? b : a));
}

export function priciestNetwork(country: CountryRates): NetworkRate | null {
  const usable = country.networks.filter((n) => n.perGbUsd > 0);
  if (usable.length === 0) return null;
  return usable.reduce((a, b) => (b.perGbUsd > a.perGbUsd ? b : a));
}

export interface PackQuote {
  paidUsd: number;
  /** GB if the phone stays on the cheapest network. */
  bestGb: number;
  /** GB if the phone lands on the most expensive network. */
  worstGb: number;
  cheapestOperator: string | null;
}

/** Quote the preset packs ($5, $10, $20 by default) for one country. */
export function quotePacks(
  country: CountryRates,
  packsUsd: number[] = [5, 10, 20],
  feeBps = DEFAULT_FEE_BPS,
): PackQuote[] {
  const cheap = cheapestNetwork(country);
  const dear = priciestNetwork(country);
  return packsUsd.map((usd) => {
    const units = BigInt(Math.round(usd * 100)) * 10_000n;
    return {
      paidUsd: usd,
      bestGb: cheap ? estimateGb(units, cheap.perGbUsd, feeBps) : 0,
      worstGb: dear ? estimateGb(units, dear.perGbUsd, feeBps) : 0,
      cheapestOperator: cheap?.operator ?? null,
    };
  });
}

export type PriceBand = "ok" | "pricey" | "extreme";

/** How a country's price per GB compares: most are fine, some are dear, a few are eye-watering. */
export function priceBand(perGbUsd: number): PriceBand {
  return perGbUsd >= 50 ? "extreme" : perGbUsd >= 10 ? "pricey" : "ok";
}

/** A data amount people can read: "9.7 GB", or "220 MB" when it's under a gigabyte. */
export function dataText(gb: number): string {
  if (gb >= 10) return `${gb.toFixed(0)} GB`;
  if (gb >= 1) return `${gb.toFixed(1)} GB`;
  const mb = gb * 1000;
  return `${mb >= 10 ? Math.round(mb / 10) * 10 : Math.max(1, Math.round(mb))} MB`;
}

export function needsRefill(balanceUsd: number, thresholdUsd = LOW_BALANCE_USD): boolean {
  return balanceUsd <= thresholdUsd;
}
