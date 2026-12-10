import { cookies, headers } from "next/headers";
import { isCountryCode } from "../../../lib/countries.ts";
import { visit, type Passport } from "../../../lib/passport.ts";
import { NextResponse } from "next/server";
import { checkCap, type CapState } from "../../../lib/cap.ts";
import { getActivity, getSim, keys } from "../../../lib/fulfil.ts";
import { DEFAULT_FEE_BPS } from "../../../lib/pricing.ts";
import { DEPLOYMENT } from "../../../lib/deployment.ts";
import { refillChain } from "../../../lib/operator.ts";
import { needsRefill } from "../../../lib/pricing.ts";
import { checkOne, lastCheck, listed } from "../../../lib/refill.ts";
import { deps } from "../../../lib/server.ts";
import { COOKIE, readToken } from "../../../lib/session.ts";
import { dailyUse, recordUsage, type UsagePoint } from "../../../lib/usage.ts";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Balances are shown in the same dollars the user paid in: $10 loaded shows as
// $10, and the rates they see already include Vado's fee.
const shown = (supplierUsd: number) => Math.floor((supplierUsd / (1 - DEFAULT_FEE_BPS / 10_000)) * 100) / 100;

// The signed-in wallet's eSIM and balance. Never returns another wallet's data.
export async function GET() {
  const wallet = readToken((await cookies()).get(COOKIE)?.value);
  if (!wallet) return NextResponse.json({ error: "signed_out" }, { status: 401 });

  // Signed in, but the database is not connected yet: there is nothing to look up.
  const d = deps();
  if (!d) return NextResponse.json({ wallet, sim: null, heldUsd: 0, activity: [] });

  const sim = await getSim(d.store, wallet);
  const heldCents = Number((await d.store.get(keys.credit(wallet))) ?? "0");
  let activity = await getActivity(d.store, wallet);
  if (!sim) return NextResponse.json({ wallet, sim: null, heldUsd: shown(heldCents / 100), activity });

  let balanceUsd: number | null = null;
  let usedUsd: number | null = null;
  let cap: CapState | null = null;
  let passport: Passport | null = null;
  let stamped: string | null = null;
  const usageKey = `usage:${wallet}`;
  let points = JSON.parse((await d.store.get(usageKey)) ?? "[]") as UsagePoint[];
  try {
    let live = await d.supplier.getSim(sim.iccid);
    // running low with auto top-up on: top up now instead of waiting for the next scheduled check
    if (needsRefill(live.balanceUsd) && (await listed(d.store)).includes(wallet)) {
      const chain = refillChain();
      if (chain && (await checkOne(wallet, { ...d, chain, selfPayers: [DEPLOYMENT.vadoZap] }).catch(() => null)) === "refilled") {
        live = await d.supplier.getSim(sim.iccid);
        activity = await getActivity(d.store, wallet);
      }
    }
    // pause or resume data if a daily cap says so
    cap = await checkCap(wallet, d, live).catch(() => null);
    balanceUsd = shown(live.balanceUsd);
    usedUsd = live.chargedUsd === null ? null : shown(live.chargedUsd);
    if (live.chargedUsd !== null) {
      // a passport stamp for where they're opening the app from, if the eSIM has been used here
      const geo = ((await headers()).get("x-vercel-ip-country") ?? "").toUpperCase();
      const v = await visit(d.store, wallet, isCountryCode(geo) ? geo : null, live.chargedUsd).catch(() => null);
      if (v) { passport = v.passport; stamped = v.fresh; }
      points = recordUsage(points, new Date().toISOString().slice(0, 10), live.chargedUsd);
      await d.store.set(usageKey, JSON.stringify(points)).catch(() => {});
    }
  } catch {
    // balance is shown as unavailable; the eSIM details still load
  }
  return NextResponse.json({
    wallet,
    sim: { installUrl: sim.installUrl, qr: sim.qr, createdAt: sim.createdAt, last4: sim.iccid.slice(-4) },
    balanceUsd,
    usedUsd,
    heldUsd: shown(heldCents / 100),
    activity,
    usage: dailyUse(points).map((p) => ({ d: p.d, usd: shown(p.usd) })),
    cap,
    passport: passport?.stamps ?? [],
    stamped,
    handle: await d.store.get(`xname:${wallet.toLowerCase()}`).catch(() => null),
    // why the last auto top-up did or didn't go through
    auto: await lastCheck(d.store, wallet).catch(() => null),
  });
}
