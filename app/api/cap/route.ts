import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { CAP_CHOICES, resumeToday, setCap } from "../../../lib/cap.ts";
import { deps } from "../../../lib/server.ts";
import { COOKIE, readToken } from "../../../lib/session.ts";

export const runtime = "nodejs";

// Set, change or remove the signed-in wallet's daily spend cap, or carry on for today.
export async function POST(req: Request) {
  const wallet = readToken((await cookies()).get(COOKIE)?.value);
  if (!wallet) return NextResponse.json({ error: "signed_out" }, { status: 401 });
  const d = deps();
  if (!d) return NextResponse.json({ error: "not_ready" }, { status: 503 });

  const body = (await req.json().catch(() => null)) as { usd?: number | null; resume?: boolean } | null;
  try {
    if (body?.resume) return NextResponse.json({ cap: await resumeToday(wallet, d) });
    const usd = body?.usd ?? null;
    if (usd !== null && !(CAP_CHOICES as readonly number[]).includes(usd)) {
      return NextResponse.json({ error: "bad_amount" }, { status: 400 });
    }
    return NextResponse.json({ cap: await setCap(wallet, usd, d) });
  } catch {
    // the supplier couldn't pause or resume just now; nothing was changed
    return NextResponse.json({ error: "try_again" }, { status: 502 });
  }
}
