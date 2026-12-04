import { NextResponse } from "next/server";
import { cleanHandle, pendingTotal } from "../../../lib/gifts.ts";
import { storeFromEnv } from "../../../lib/store.ts";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// How much data is waiting for an X handle. Shown on its gift page before sign-in.
export async function GET(req: Request) {
  const handle = cleanHandle(new URL(req.url).searchParams.get("handle") ?? "");
  if (!handle) return NextResponse.json({ error: "bad_handle" }, { status: 400 });
  const store = storeFromEnv();
  if (!store) return NextResponse.json({ handle, usd: 0, count: 0 });
  return NextResponse.json({ handle, ...(await pendingTotal(store, handle)) });
}
