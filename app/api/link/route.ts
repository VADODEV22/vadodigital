import { NextResponse } from "next/server";
import type { Hex } from "viem";
import { linkWallet } from "../../../lib/gifts.ts";
import { publicClient } from "../../../lib/onchain.ts";
import { deps } from "../../../lib/server.ts";
import { COOKIE, createToken } from "../../../lib/session.ts";
import { issuedAtIsFresh, linkMessage } from "../../../lib/signin.ts";
import { xUser } from "../../../lib/xauth.ts";

export const runtime = "nodejs";

// Moves the eSIM claimed with an X handle to a wallet the person controls.
// Needs both proofs: the X sign-in, and a signature from the wallet.
export async function POST(req: Request) {
  const b = (await req.json().catch(() => null)) as { token?: string; wallet?: string; issuedAt?: number; signature?: string } | null;
  const wallet = b?.wallet ?? "";
  const issuedAt = Number(b?.issuedAt);
  const signature = b?.signature ?? "";
  if (!/^0x[0-9a-fA-F]{40}$/.test(wallet) || !/^0x[0-9a-fA-F]+$/.test(signature) || !issuedAtIsFresh(issuedAt)) {
    return NextResponse.json({ error: "bad_request" }, { status: 400 });
  }
  const d = deps();
  if (!d) return NextResponse.json({ error: "not_ready" }, { status: 503 });

  const who = await xUser(b?.token ?? "");
  if (!who) return NextResponse.json({ error: "signed_out" }, { status: 401 });

  const ok = await publicClient()
    .verifyMessage({ address: wallet as Hex, message: linkMessage(wallet, who.handle, issuedAt), signature: signature as Hex })
    .catch(() => false);
  if (!ok) return NextResponse.json({ error: "bad_signature" }, { status: 401 });

  const result = await linkWallet({ handle: who.handle, subject: who.subject, to: wallet }, d);
  if (result.state !== "ok") {
    const status = result.state === "busy" ? 409 : result.state === "has_sim" ? 409 : result.state === "taken" ? 403 : 404;
    return NextResponse.json({ error: result.state }, { status });
  }

  const token = createToken(result.wallet);
  if (!token) return NextResponse.json({ error: "not_ready" }, { status: 503 });
  const res = NextResponse.json({ wallet: result.wallet });
  res.cookies.set(COOKIE, token, { httpOnly: true, secure: true, sameSite: "lax", path: "/", maxAge: 7 * 24 * 60 * 60 });
  return res;
}
