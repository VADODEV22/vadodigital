import { NextResponse } from "next/server";
import { claimGifts, inbox, pendingTotal } from "../../../lib/gifts.ts";
import { cleanCode, linkName } from "../../../lib/links.ts";
import { deps } from "../../../lib/server.ts";
import { COOKIE, createToken } from "../../../lib/session.ts";
import { privyUser } from "../../../lib/xauth.ts";

export const runtime = "nodejs";
export const maxDuration = 60;

// Someone opened a claim link and signed in. The first person to do so owns it.
export async function POST(req: Request) {
  const body = (await req.json().catch(() => null)) as { token?: string; code?: string } | null;
  const code = cleanCode(body?.code ?? "");
  if (!code) return NextResponse.json({ error: "bad_link" }, { status: 400 });
  const d = deps();
  if (!d) return NextResponse.json({ error: "not_ready" }, { status: 503 });
  const who = await privyUser(body?.token ?? "");
  if (!who) return NextResponse.json({ error: "signed_out" }, { status: 401 });
  if (!who.wallet) return NextResponse.json({ error: "wallet_pending" }, { status: 409 });

  const name = linkName(code);
  const before = await pendingTotal(d.store, name);
  const result = await claimGifts({ handle: name, subject: who.subject, wallet: who.wallet }, d);
  if (result.state === "taken") return NextResponse.json({ error: "taken" }, { status: 403 });
  if (result.state === "busy") return NextResponse.json({ error: "busy" }, { status: 409 });

  const token = createToken(result.wallet);
  if (!token) return NextResponse.json({ error: "not_ready" }, { status: 503 });
  const res = NextResponse.json({
    wallet: result.wallet, delivered: result.delivered, usd: result.usd || before.usd, waiting: result.waiting,
    opensAt: result.opensAt, newSim: result.newSim, empty: before.count === 0 && result.delivered === 0,
    notes: (await inbox(d.store, name).catch(() => [])).map((n) => n.note),
  });
  res.cookies.set(COOKIE, token, { httpOnly: true, secure: true, sameSite: "lax", path: "/", maxAge: 7 * 24 * 60 * 60 });
  return res;
}
