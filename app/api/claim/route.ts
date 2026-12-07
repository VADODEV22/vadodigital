import { NextResponse } from "next/server";
import { claimGifts, inbox, pendingFor } from "../../../lib/gifts.ts";
import { deps } from "../../../lib/server.ts";
import { COOKIE, createToken } from "../../../lib/session.ts";
import { xUser } from "../../../lib/xauth.ts";

export const runtime = "nodejs";
export const maxDuration = 60;

// Someone signed in with X. Deliver any data that was sent to their handle and
// sign them in to the wallet that holds it.
export async function POST(req: Request) {
  const body = (await req.json().catch(() => null)) as { token?: string } | null;
  const d = deps();
  if (!d) return NextResponse.json({ error: "not_ready" }, { status: 503 });

  const who = await xUser(body?.token ?? "");
  if (!who) return NextResponse.json({ error: "signed_out" }, { status: 401 });
  // the wallet is made in the browser right after the first sign-in
  if (!who.wallet) return NextResponse.json({ error: "wallet_pending" }, { status: 409 });

  const result = await claimGifts({ handle: who.handle, subject: who.subject, wallet: who.wallet }, d);
  if (result.state === "taken") return NextResponse.json({ error: "handle_taken", handle: who.handle }, { status: 403 });
  if (result.state === "busy") return NextResponse.json({ error: "busy" }, { status: 409 });

  // gifts go to the wallet on record, which is their own once they have linked one
  const token = createToken(result.wallet);
  if (!token) return NextResponse.json({ error: "not_ready" }, { status: 503 });
  const res = NextResponse.json({
    handle: who.handle, wallet: result.wallet, linked: result.wallet !== who.wallet, delivered: result.delivered, usd: result.usd,
    waiting: (await pendingFor(d.store, who.handle)).length, newSim: result.newSim,
    // notes that came with their gifts, shown only to them
    notes: (await inbox(d.store, who.handle).catch(() => [])).map((n) => ({ from: n.from, note: n.note })),
  });
  res.cookies.set(COOKIE, token, { httpOnly: true, secure: true, sameSite: "lax", path: "/", maxAge: 7 * 24 * 60 * 60 });
  return res;
}
