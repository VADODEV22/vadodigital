// $VD holder checks. Everything here is off until VD_TOKEN is set, so the
// app behaves exactly as before until the token is live.
//
// Env:
//   VD_TOKEN      the token's address on Robinhood Chain
//   VD_HOLD_MIN   whole tokens needed for the holder price and 1.25x VDX
//   VD_HOLD_HIGH  whole tokens for 1.5x VDX (optional)

import { isAddress } from "viem";
import { DEFAULT_FEE_BPS } from "./pricing.ts";
import type { Store } from "./store.ts";
import launched from "./vdtoken.json" with { type: "json" };

/** Holders pay 10% less: Vado keeps 5% instead of 15%. */
export const HOLDER_FEE_BPS = 500;

type Env = Record<string, string | undefined>;

export interface VdConfig { token: `0x${string}`; min: number; high: number }

export function vdConfig(env: Env = process.env): VdConfig | null {
  // the env can override it; otherwise the launched token
  const token = env.VD_TOKEN?.trim() || (env === process.env ? (launched as { address: string | null }).address ?? undefined : undefined);
  const fromFile = env === process.env ? (launched as { holdMin?: number; holdHigh?: number }) : {};
  const min = Number(env.VD_HOLD_MIN ?? fromFile.holdMin ?? "0");
  const high = Number(env.VD_HOLD_HIGH ?? fromFile.holdHigh ?? "0");
  if (!token || !isAddress(token) || !(min > 0)) return null;
  return { token: token as `0x${string}`, min, high: high > min ? high : 0 };
}

/** 0 = not a holder, 1 = holder, 2 = big holder. */
export function tierFor(balance: number, cfg: VdConfig): number {
  if (cfg.high > 0 && balance >= cfg.high) return 2;
  return balance >= cfg.min ? 1 : 0;
}

export function feeBpsFor(tier: number): number {
  return tier > 0 ? HOLDER_FEE_BPS : DEFAULT_FEE_BPS;
}

/** Reads a wallet's whole-token balance. Swappable in tests. */
export type BalanceReader = (token: `0x${string}`, wallet: string) => Promise<number>;

export async function chainBalance(token: `0x${string}`, wallet: string): Promise<number> {
  const { publicClient } = await import("./onchain.ts");
  const { erc20Abi } = await import("./abi.ts");
  const c = publicClient();
  const [raw, dec] = await Promise.all([
    c.readContract({ address: token, abi: erc20Abi, functionName: "balanceOf", args: [wallet as `0x${string}`] }) as Promise<bigint>,
    c.readContract({ address: token, abi: erc20Abi, functionName: "decimals" }).catch(() => 18) as Promise<number>,
  ]);
  return Number(raw / 10n ** BigInt(Math.max(0, Number(dec) - 2))) / 100;
}

/** A wallet's holder tier, cached for five minutes. Any failure counts as not a holder. */
export async function vdTier(store: Store | null, wallet: string, env: Env = process.env, read: BalanceReader = chainBalance): Promise<number> {
  const cfg = vdConfig(env);
  if (!cfg || !/^0x[0-9a-fA-F]{40}$/.test(wallet)) return 0;
  const key = `vd:tier:${wallet.toLowerCase()}`;
  const cached = store ? await store.get(key).catch(() => null) : null;
  if (cached !== null) return Number(cached);
  const tier = tierFor(await read(cfg.token, wallet).catch(() => 0), cfg);
  if (store) await store.set(key, String(tier), { exSec: 300 }).catch(() => {});
  return tier;
}
