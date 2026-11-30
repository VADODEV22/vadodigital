import deployed from "../contracts/deployments/4663.json" with { type: "json" };

export const DEPLOYMENT = {
  chainId: deployed.chainId,
  usdg: deployed.usdg as `0x${string}`,
  vadoPay: deployed.vadoPay as `0x${string}`,
  vadoZap: deployed.vadoZap as `0x${string}`,
} as const;
