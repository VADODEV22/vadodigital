import { NextResponse } from "next/server";
import { allRates } from "../../../../lib/allrates.ts";

export const runtime = "nodejs";

// The cheapest fee-inclusive price per GB in every country we cover, for the map.
export async function GET() {
  const body = await allRates();
  if (!body) return NextResponse.json({ error: "supplier_unavailable" }, { status: 502 });
  return NextResponse.json(body, {
    headers: body.source === "live" ? { "Cache-Control": "public, s-maxage=3600, stale-while-revalidate=600" } : {},
  });
}
