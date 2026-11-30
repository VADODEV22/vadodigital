import { NextResponse } from "next/server";
import type { Hex } from "viem";
import { publicClient } from "../../../lib/onchain.ts";
import { COOKIE, createToken, issuedAtIsFresh, signInMessage } from "../../../lib/session.ts";

export const runtime = "nodejs";

export async function POST(req: Request) {
  const b = (await req.json().catch(() => null)) as { wallet?: string; issuedAt?: number; signature?: string } | null;
  const wallet = b?.wallet ?? "";
  const issuedAt = Number(b?.issuedAt);
  const signature = b?.signature ?? "";
  if (!/^0x[0-9a-fA-F]{40}$/.test(wallet) || !/^0x[0-9a-fA-F]+$/.test(signature) || !issuedAtIsFresh(issuedAt)) {
    return NextResponse.json({ error: "bad_request" }, { status: 400 });
  }

  // verifyMessage also handles smart-contract wallets by asking the chain.
  const ok = await publicClient()
    .verifyMessage({ address: wallet as Hex, message: signInMessage(wallet, issuedAt), signature: signature as Hex })
    .catch(() => false);
  if (!ok) return NextResponse.json({ error: "bad_signature" }, { status: 401 });

  const token = createToken(wallet);
  if (!token) return NextResponse.json({ error: "not_ready" }, { status: 503 });

  const res = NextResponse.json({ wallet: wallet.toLowerCase() });
  res.cookies.set(COOKIE, token, { httpOnly: true, secure: true, sameSite: "lax", path: "/", maxAge: 7 * 24 * 60 * 60 });
  return res;
}

export async function DELETE() {
  const res = NextResponse.json({ ok: true });
  res.cookies.delete(COOKIE);
  return res;
}
