import { NextResponse } from "next/server";
import { DEPLOYMENT } from "../../../lib/deployment.ts";
import { operatorGas, refillChain } from "../../../lib/operator.ts";
import { sweep } from "../../../lib/refill.ts";
import { deps } from "../../../lib/server.ts";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

// The scheduled check: top up every wallet that is running low and has a rule.
export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET;
  if (secret && req.headers.get("authorization") !== `Bearer ${secret}`) {
    return NextResponse.json({ error: "forbidden" }, { status: 401 });
  }
  const d = deps();
  const chain = refillChain();
  if (!d || !chain) return NextResponse.json({ ran: false, reason: "not_set_up" });

  const gas = await operatorGas();
  if (gas && !gas.ok) return NextResponse.json({ ran: false, reason: "operator_needs_gas", operator: gas.address }, { status: 503 });

  // at most one sweep every few minutes, whoever calls
  if (!(await d.store.set("refill:sweep", "1", { nx: true, exSec: 240 }))) {
    return NextResponse.json({ ran: false, reason: "just_ran" });
  }
  const results = await sweep({ ...d, chain, selfPayers: [DEPLOYMENT.vadoZap] });
  const counts: Record<string, number> = {};
  for (const r of Object.values(results)) counts[r] = (counts[r] ?? 0) + 1;
  return NextResponse.json({ ran: true, checked: Object.keys(results).length, counts });
}
