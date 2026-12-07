import { NextResponse } from "next/server";
import { sweepCaps } from "../../../lib/cap.ts";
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
  if (!d) return NextResponse.json({ ran: false, reason: "not_set_up" });

  // daily spend caps are checked on the same schedule, and don't need the operator
  let caps: { checked: number; paused: number } | null = null;
  if (await d.store.set("cap:sweep", "1", { nx: true, exSec: 240 })) caps = await sweepCaps(d).catch(() => null);

  const chain = refillChain();
  if (!chain) return NextResponse.json({ ran: false, reason: "not_set_up", caps });

  const gas = await operatorGas();
  if (gas && !gas.ok) return NextResponse.json({ ran: false, reason: "operator_needs_gas", operator: gas.address, caps }, { status: 503 });

  // at most one sweep every few minutes, whoever calls
  if (!(await d.store.set("refill:sweep", "1", { nx: true, exSec: 240 }))) {
    return NextResponse.json({ ran: false, reason: "just_ran", caps });
  }
  const results = await sweep({ ...d, chain, selfPayers: [DEPLOYMENT.vadoZap] });
  const counts: Record<string, number> = {};
  for (const r of Object.values(results)) counts[r] = (counts[r] ?? 0) + 1;
  return NextResponse.json({ ran: true, checked: Object.keys(results).length, counts, caps });
}
