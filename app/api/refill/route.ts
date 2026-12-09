import { NextResponse } from "next/server";
import { sweepCaps } from "../../../lib/cap.ts";
import { DEPLOYMENT, SELF_PAYERS } from "../../../lib/deployment.ts";
import { familyChain, operatorGas, refillChain, savingsChain } from "../../../lib/operator.ts";
import { sweep } from "../../../lib/refill.ts";
import { deps } from "../../../lib/server.ts";
import { sweepAlerts } from "../../../lib/alerts.ts";
import { getSim } from "../../../lib/fulfil.ts";
import { DEFAULT_FEE_BPS } from "../../../lib/pricing.ts";
import { pushSender } from "../../../lib/push.ts";
import { listed } from "../../../lib/refill.ts";
import { sweepSavings } from "../../../lib/savings.ts";
import { sweepFamily } from "../../../lib/family.ts";
import { openDueGifts } from "../../../lib/gifts.ts";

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

  // low balance alerts, on the same schedule
  let alerts: Record<string, number> | null = null;
  if (await d.store.set("push:sweep", "1", { nx: true, exSec: 240 })) {
    const auto = await listed(d.store).catch(() => [] as string[]);
    alerts = await sweepAlerts({
      store: d.store,
      balance: async (w) => { const sim = await getSim(d.store, w); return sim ? (await d.supplier.getSim(sim.iccid)).balanceUsd : null; },
      shown: (u) => Math.floor((u / (1 - DEFAULT_FEE_BPS / 10_000)) * 100) / 100,
      autoOn: async (w) => auto.includes(w),
      send: await pushSender(d.store),
    }).catch(() => null);
  }

  // timed gifts whose moment has come
  let opened: number | null = null;
  if (await d.store.set("timed:sweep", "1", { nx: true, exSec: 240 })) opened = await openDueGifts(d).catch(() => null);

  const chain = refillChain();
  if (!chain) return NextResponse.json({ ran: false, reason: "not_set_up", caps, alerts, opened });

  const gas = await operatorGas();
  if (gas && !gas.ok) return NextResponse.json({ ran: false, reason: "operator_needs_gas", operator: gas.address, caps, alerts, opened }, { status: 503 });

  // at most one sweep every few minutes, whoever calls
  if (!(await d.store.set("refill:sweep", "1", { nx: true, exSec: 240 }))) {
    return NextResponse.json({ ran: false, reason: "just_ran", caps, alerts, opened });
  }
  const results = await sweep({ ...d, chain, selfPayers: SELF_PAYERS });
  // savings: turn each saver's interest into data, once it covers a top-up
  const sc = savingsChain();
  const savings = sc ? await sweepSavings({ ...d, chain: sc, selfPayers: SELF_PAYERS }).catch(() => null) : null;
  // family plans: top up members who are running low, from the payer's wallet
  const fc = familyChain();
  const family = fc ? await sweepFamily({ ...d, chain: fc }).catch(() => null) : null;
  const counts: Record<string, number> = {};
  for (const r of Object.values(results)) counts[r] = (counts[r] ?? 0) + 1;
  return NextResponse.json({ ran: true, checked: Object.keys(results).length, counts, caps, alerts, opened, savings: savings ? Object.values(savings) : null, family: family ? Object.values(family) : null });
}
