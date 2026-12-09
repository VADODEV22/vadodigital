import { NextResponse } from "next/server";
import { cleanHandle, pendingTotal } from "../../../lib/gifts.ts";
import { cleanCode, linkName } from "../../../lib/links.ts";
import { storeFromEnv } from "../../../lib/store.ts";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// How much data is waiting for an X handle. Shown on its gift page before sign-in.
export async function GET(req: Request) {
  const q = new URL(req.url).searchParams;
  const code = cleanCode(q.get("link") ?? "");
  if (code) {
    const store = storeFromEnv();
    return NextResponse.json(store ? await pendingTotal(store, linkName(code)) : { usd: 0, count: 0, opensAt: null });
  }
  const handle = cleanHandle(q.get("handle") ?? "");
  if (!handle) return NextResponse.json({ error: "bad_handle" }, { status: 400 });
  const store = storeFromEnv();
  if (!store) return NextResponse.json({ handle, usd: 0, count: 0 });
  return NextResponse.json({ handle, ...(await pendingTotal(store, handle)) });
}
