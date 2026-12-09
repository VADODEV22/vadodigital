import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { DEPLOYMENT, SELF_PAYERS } from "../../../lib/deployment.ts";
import { refillChain } from "../../../lib/operator.ts";
import { checkOne, register } from "../../../lib/refill.ts";
import { deps } from "../../../lib/server.ts";
import { COOKIE, readToken } from "../../../lib/session.ts";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

// Called after the wallet turns auto top-up on or off. The rule itself lives
// on-chain; this only notes which wallets are worth checking.
export async function POST() {
  const wallet = readToken((await cookies()).get(COOKIE)?.value);
  if (!wallet) return NextResponse.json({ error: "signed_out" }, { status: 401 });
  const d = deps();
  const chain = refillChain();
  if (!d || !chain) return NextResponse.json({ error: "not_ready" }, { status: 503 });

  const rule = await chain.rule(wallet);
  const on = rule.amountUnits > 0n;
  await register(d.store, wallet, on);
  // if they're already low, don't make them wait for the next check
  const outcome = on ? await checkOne(wallet, { ...d, chain, selfPayers: SELF_PAYERS }).catch(() => "failed" as const) : null;
  return NextResponse.json({ on, outcome });
}
