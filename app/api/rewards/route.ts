import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { rewardsFor, MULTIPLIER } from "../../../lib/rewards.ts";
import { deps } from "../../../lib/server.ts";
import { COOKIE, readToken } from "../../../lib/session.ts";
import { vdConfig, vdTier } from "../../../lib/vd.ts";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// The signed-in wallet's VDX, invite link and holder status.
export async function GET() {
  const wallet = readToken((await cookies()).get(COOKIE)?.value);
  if (!wallet) return NextResponse.json({ error: "signed_out" }, { status: 401 });
  const d = deps();
  if (!d) return NextResponse.json({ error: "not_ready" }, { status: 503 });
  const [r, tier] = await Promise.all([rewardsFor(d.store, wallet), vdTier(d.store, wallet)]);
  const cfg = vdConfig();
  return NextResponse.json({
    ...r,
    link: `https://vado.digital/?r=${r.code}`,
    tier,
    multiplier: MULTIPLIER[tier] ?? 1,
    vd: cfg ? { live: true, min: cfg.min, high: cfg.high } : { live: false },
  });
}
