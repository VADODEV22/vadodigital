import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { addSub, removeSub, subsOf, validSub } from "../../../lib/alerts.ts";
import { pushKeys } from "../../../lib/push.ts";
import { deps } from "../../../lib/server.ts";
import { COOKIE, readToken } from "../../../lib/session.ts";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

async function who() {
  const wallet = readToken((await cookies()).get(COOKIE)?.value);
  const d = deps();
  return { wallet, store: d?.store ?? null };
}

// Whether this wallet has low balance alerts on, and the key a device needs to subscribe.
export async function GET() {
  const { wallet, store } = await who();
  if (!wallet) return NextResponse.json({ error: "signed_out" }, { status: 401 });
  if (!store) return NextResponse.json({ error: "not_ready" }, { status: 503 });
  const [keys, subs] = await Promise.all([pushKeys(store), subsOf(store, wallet)]);
  return NextResponse.json({ publicKey: keys.publicKey, devices: subs.map((s) => s.endpoint) });
}

// Turn alerts on for this device.
export async function POST(req: Request) {
  const { wallet, store } = await who();
  if (!wallet) return NextResponse.json({ error: "signed_out" }, { status: 401 });
  if (!store) return NextResponse.json({ error: "not_ready" }, { status: 503 });
  const body = (await req.json().catch(() => null)) as { sub?: unknown } | null;
  if (!validSub(body?.sub)) return NextResponse.json({ error: "bad_subscription" }, { status: 400 });
  await addSub(store, wallet, body.sub);
  return NextResponse.json({ on: true });
}

// Turn alerts off for this device, or for every device when no endpoint is given.
export async function DELETE(req: Request) {
  const { wallet, store } = await who();
  if (!wallet) return NextResponse.json({ error: "signed_out" }, { status: 401 });
  if (!store) return NextResponse.json({ error: "not_ready" }, { status: 503 });
  const body = (await req.json().catch(() => null)) as { endpoint?: string } | null;
  await removeSub(store, wallet, typeof body?.endpoint === "string" ? body.endpoint : undefined);
  return NextResponse.json({ on: false });
}
