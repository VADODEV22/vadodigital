import { NextResponse } from "next/server";
import { claimDrop } from "../../../lib/drops.ts";
import { cleanCode } from "../../../lib/links.ts";
import { deps } from "../../../lib/server.ts";
import { COOKIE, createToken } from "../../../lib/session.ts";
import { privyUser } from "../../../lib/xauth.ts";

export const runtime = "nodejs";
export const maxDuration = 60;

// Someone opened a drop and signed in with X. One share per X account.
export async function POST(req: Request) {
  const body = (await req.json().catch(() => null)) as { token?: string; code?: string } | null;
  const code = cleanCode(body?.code ?? "");
  if (!code) return NextResponse.json({ error: "bad_link" }, { status: 400 });
  const d = deps();
  if (!d) return NextResponse.json({ error: "not_ready" }, { status: 503 });
  const who = await privyUser(body?.token ?? "");
  if (!who) return NextResponse.json({ error: "signed_out" }, { status: 401 });
  if (!who.x) return NextResponse.json({ error: "x_only" }, { status: 403 });
  if (!who.wallet) return NextResponse.json({ error: "wallet_pending" }, { status: 409 });

  const r = await claimDrop(code, { x: who.x, wallet: who.wallet }, d);
  if (r.state === "busy") return NextResponse.json({ error: "busy" }, { status: 409 });
  if (r.state !== "ok") return NextResponse.json({ error: r.state }, { status: r.state === "none" ? 404 : 410 });
  const token = createToken(who.wallet);
  const res = NextResponse.json(r);
  if (token) res.cookies.set(COOKIE, token, { httpOnly: true, secure: true, sameSite: "lax", path: "/", maxAge: 7 * 24 * 60 * 60 });
  return res;
}
