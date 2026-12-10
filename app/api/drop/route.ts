import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { vadoPayAbi } from "../../../lib/abi.ts";
import { DEPLOYMENT } from "../../../lib/deployment.ts";
import { createDrop, dropState, MAX_PEOPLE, MIN_PEOPLE, myDrops, returnLeftover } from "../../../lib/drops.ts";
import { cleanNote } from "../../../lib/gifts.ts";
import { cleanCode } from "../../../lib/links.ts";
import { publicClient } from "../../../lib/onchain.ts";
import { deps } from "../../../lib/server.ts";
import { COOKIE, readToken } from "../../../lib/session.ts";
import { xConfig } from "../../../lib/xauth.ts";

export const runtime = "nodejs";
export const maxDuration = 60;

const usd = (u: bigint | string) => Number(u) / 1e6;

// Your drops: how many are claimed, and whether there's anything left to take back.
export async function GET() {
  const wallet = readToken((await cookies()).get(COOKIE)?.value);
  if (!wallet) return NextResponse.json({ error: "signed_out" }, { status: 401 });
  const d = deps();
  if (!d) return NextResponse.json({ drops: [] });
  const out = [];
  for (const code of await myDrops(d.store, wallet)) {
    const s = await dropState(d.store, code).catch(() => null);
    if (!s) continue;
    const leftover = s.fundedUnits - BigInt(s.meta.shareUnits) * BigInt(s.claims.length);
    out.push({
      code, url: `https://vado.digital/d/${code}`, n: s.meta.n, share: usd(s.meta.shareUnits), claimed: s.claims.length,
      funded: s.fundedUnits > 0n, closed: Boolean(s.meta.closed), leftover: s.meta.closed ? 0 : Math.max(0, usd(leftover)), at: s.meta.at,
    });
  }
  return NextResponse.json({ drops: out });
}

// New drop: { n, share (dollars), note }. Or { action: "return", code } to take back what's left.
export async function POST(req: Request) {
  const wallet = readToken((await cookies()).get(COOKIE)?.value);
  if (!wallet) return NextResponse.json({ error: "signed_out" }, { status: 401 });
  const d = deps();
  if (!d || !xConfig()) return NextResponse.json({ error: "not_ready" }, { status: 503 });
  const body = (await req.json().catch(() => null)) as { n?: number; share?: number; note?: string; action?: string; code?: string } | null;

  if (body?.action === "return") {
    const code = cleanCode(body.code ?? "");
    if (!code) return NextResponse.json({ error: "bad_link" }, { status: 400 });
    const r = await returnLeftover(code, wallet, d);
    if (r.state === "ok") return NextResponse.json(r);
    return NextResponse.json({ error: r.state }, { status: r.state === "not_yours" ? 403 : r.state === "busy" ? 409 : 400 });
  }

  const n = Math.floor(Number(body?.n));
  if (!(n >= MIN_PEOPLE && n <= MAX_PEOPLE)) return NextResponse.json({ error: "bad_people" }, { status: 400 });
  const c = publicClient();
  const [simFee, minTopUp] = await Promise.all([
    c.readContract({ address: DEPLOYMENT.vadoPay, abi: vadoPayAbi, functionName: "simFee" }),
    c.readContract({ address: DEPLOYMENT.vadoPay, abi: vadoPayAbi, functionName: "minTopUp" }),
  ]).catch(() => [null, null] as const);
  if (simFee === null || minTopUp === null) return NextResponse.json({ error: "chain" }, { status: 502 });
  const shareUnits = BigInt(Math.round(Number(body?.share) * 1e6));
  // a newcomer's share has to cover the eSIM and still leave a real top-up
  if (!(shareUnits >= simFee + minTopUp)) return NextResponse.json({ error: "share_too_small", min: usd(simFee + minTopUp) }, { status: 400 });
  const { code, address } = await createDrop(d.store, { payer: wallet, n, shareUnits, simFeeUnits: simFee, note: cleanNote(body?.note ?? "") || null });
  return NextResponse.json({ code, address, url: `https://vado.digital/d/${code}`, totalUnits: String(shareUnits * BigInt(n)) });
}
