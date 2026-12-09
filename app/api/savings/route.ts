import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { vadoSavingsAbi } from "../../../lib/abi.ts";
import { DEPLOYMENT } from "../../../lib/deployment.ts";
import { publicClient } from "../../../lib/onchain.ts";
import { EST_APY, addSaver, lastHarvest } from "../../../lib/savings.ts";
import { deps } from "../../../lib/server.ts";
import { COOKIE, readToken } from "../../../lib/session.ts";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const usd = (units: bigint) => Number(units) / 1e6;

async function read(wallet: `0x${string}`) {
  const save = { address: DEPLOYMENT.vadoSavings!, abi: vadoSavingsAbi } as const;
  const c = publicClient();
  const [balance, principal, earned, shares, keep] = await Promise.all([
    c.readContract({ ...save, functionName: "balanceOf", args: [wallet] }),
    c.readContract({ ...save, functionName: "principalOf", args: [wallet] }),
    c.readContract({ ...save, functionName: "earned", args: [wallet] }),
    c.readContract({ ...save, functionName: "sharesOf", args: [wallet] }),
    c.readContract({ ...save, functionName: "keepInterest", args: [wallet] }),
  ]);
  return { balance: usd(balance), principal: usd(principal), earned: usd(earned), shares: shares.toString(), keep };
}

// The signed-in wallet's savings.
export async function GET() {
  const wallet = readToken((await cookies()).get(COOKIE)?.value) as `0x${string}` | null;
  if (!wallet) return NextResponse.json({ error: "signed_out" }, { status: 401 });
  if (!DEPLOYMENT.vadoSavings) return NextResponse.json({ live: false, estApy: EST_APY });
  const d = deps();
  const s = await read(wallet).catch(() => null);
  if (!s) return NextResponse.json({ error: "chain" }, { status: 502 });
  return NextResponse.json({
    live: true, contract: DEPLOYMENT.vadoSavings, vault: DEPLOYMENT.savingsVault, estApy: EST_APY, ...s,
    lastHarvest: d ? await lastHarvest(d.store, wallet).catch(() => null) : null,
  });
}

// After a deposit: add the wallet to the list the scheduled job checks.
export async function POST() {
  const wallet = readToken((await cookies()).get(COOKIE)?.value) as `0x${string}` | null;
  if (!wallet) return NextResponse.json({ error: "signed_out" }, { status: 401 });
  const d = deps();
  if (!d || !DEPLOYMENT.vadoSavings) return NextResponse.json({ error: "not_ready" }, { status: 503 });
  const s = await read(wallet).catch(() => null);
  if (!s || s.shares === "0") return NextResponse.json({ error: "no_savings" }, { status: 400 });
  await addSaver(d.store, wallet);
  return NextResponse.json({ ok: true, ...s });
}
