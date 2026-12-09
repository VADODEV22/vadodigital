import deployed from "../contracts/deployments/4663.json" with { type: "json" };
import batch from "../contracts/deployments/4663-batch.json" with { type: "json" };
import savings from "../contracts/deployments/4663-savings.json" with { type: "json" };
import family from "../contracts/deployments/4663-family.json" with { type: "json" };

export const DEPLOYMENT = {
  chainId: deployed.chainId,
  usdg: deployed.usdg as `0x${string}`,
  vadoPay: deployed.vadoPay as `0x${string}`,
  vadoZap: deployed.vadoZap as `0x${string}`,
  /** The bulk-send helper. Null until it has been deployed. */
  vadoBatch: (batch as { vadoBatch: string | null }).vadoBatch as `0x${string}` | null,
  /** Savings that pay for data. Null until it has been deployed. */
  vadoSavings: (savings as { vadoSavings: string | null }).vadoSavings as `0x${string}` | null,
  /** The Morpho USDG vault savings are lent through. */
  savingsVault: savings.vault as `0x${string}`,
  /** The family plan. Null until it has been deployed. */
  vadoFamily: (family as { vadoFamily: string | null }).vadoFamily as `0x${string}` | null,
} as const;

/** Vado's own helper contracts. A payment from one of them counts as the wallet paying for itself. */
export const SELF_PAYERS: string[] = [deployed.vadoZap, (savings as { vadoSavings: string | null }).vadoSavings].filter((a): a is string => Boolean(a));
