import { NextResponse } from "next/server";
import { CitrusSupplier } from "../../../lib/supplier/citrus.ts";
import { isCountryCode } from "../../../lib/countries.ts";
import { publicQuote, type PublicQuote } from "../../../lib/quote.ts";
import { SNAPSHOT, SNAPSHOT_DATE } from "../../../lib/snapshot.ts";

export const runtime = "nodejs";

const TTL_MS = 60 * 60 * 1000;
const cache = new Map<string, { at: number; quote: PublicQuote | null }>();

export async function GET(req: Request) {
  const code = (new URL(req.url).searchParams.get("country") ?? "").toUpperCase();
  if (!isCountryCode(code)) {
    return NextResponse.json({ error: "bad_country" }, { status: 400 });
  }

  const key = process.env.CITRUS_API_KEY;
  if (!key) {
    const snap = SNAPSHOT[code];
    if (!snap) return NextResponse.json({ error: "not_connected" }, { status: 503 });
    return NextResponse.json(publicQuote(snap, "snapshot", SNAPSHOT_DATE));
  }

  const hit = cache.get(code);
  if (hit && Date.now() - hit.at < TTL_MS) return respond(hit.quote);

  try {
    const supplier = new CitrusSupplier({ apiKey: key });
    const [rates] = await supplier.getRates(code);
    const quote = rates && rates.hasData && rates.networks.length > 0
      ? publicQuote(rates, "live", new Date().toISOString().slice(0, 10))
      : null;
    cache.set(code, { at: Date.now(), quote });
    return respond(quote);
  } catch {
    // Never pass supplier errors (or anything about the key) to the browser.
    return NextResponse.json({ error: "supplier_unavailable" }, { status: 502 });
  }
}

function respond(quote: PublicQuote | null) {
  if (!quote) return NextResponse.json({ error: "no_coverage" }, { status: 404 });
  return NextResponse.json(quote, {
    headers: { "Cache-Control": "public, s-maxage=3600, stale-while-revalidate=600" },
  });
}
