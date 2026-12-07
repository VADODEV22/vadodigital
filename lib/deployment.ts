import deployed from "../contracts/deployments/4663.json" with { type: "json" };
import batch from "../contracts/deployments/4663-batch.json" with { type: "json" };

export const DEPLOYMENT = {
  chainId: deployed.chainId,
  usdg: deployed.usdg as `0x${string}`,
  vadoPay: deployed.vadoPay as `0x${string}`,
  vadoZap: deployed.vadoZap as `0x${string}`,
  /** The bulk-send helper. Null until it has been deployed. */
  vadoBatch: (batch as { vadoBatch: string | null }).vadoBatch as `0x${string}` | null,
} as const;
