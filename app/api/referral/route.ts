import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { getActivity, getSim } from "../../../lib/fulfil.ts";
import { bindReferrer, cleanCode } from "../../../lib/rewards.ts";
import { deps } from "../../../lib/server.ts";
import { COOKIE, readToken } from "../../../lib/session.ts";

export const runtime = "nodejs";

// Save who invited the signed-in wallet. Only a wallet that has never paid can be invited.
export async function POST(req: Request) {
  const wallet = readToken((await cookies()).get(COOKIE)?.value);
  if (!wallet) return NextResponse.json({ error: "signed_out" }, { status: 401 });
  const body = (await req.json().catch(() => null)) as { code?: string } | null;
  const code = cleanCode(body?.code ?? "");
  if (!code) return NextResponse.json({ state: "unknown" }, { status: 400 });
  const d = deps();
  if (!d) return NextResponse.json({ error: "not_ready" }, { status: 503 });
  const history = Boolean(await getSim(d.store, wallet)) || (await getActivity(d.store, wallet)).length > 0;
  const state = await bindReferrer(d.store, wallet, code, history);
  return NextResponse.json({ state });
}
