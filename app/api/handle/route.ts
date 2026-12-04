import { NextResponse } from "next/server";
import { cleanHandle, ownerOf, registerHandle } from "../../../lib/gifts.ts";
import { storeFromEnv } from "../../../lib/store.ts";
import { xConfig } from "../../../lib/xauth.ts";

export const runtime = "nodejs";

// Gives the address to pay when sending data to an X handle. It only links a
// handle to its fixed stand-in address, so it is safe for anyone to call.
export async function POST(req: Request) {
  const body = (await req.json().catch(() => null)) as { handle?: string } | null;
  const handle = cleanHandle(body?.handle ?? "");
  if (!handle) return NextResponse.json({ error: "bad_handle" }, { status: 400 });

  const store = storeFromEnv();
  if (!store || !xConfig()) return NextResponse.json({ error: "not_ready" }, { status: 503 });

  const address = await registerHandle(store, handle);
  return NextResponse.json({ handle, address, joined: Boolean(await ownerOf(store, handle)) });
}
