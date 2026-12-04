import { NextResponse } from "next/server";
import type { Hex } from "viem";
import { DEPLOYMENT } from "../../../lib/deployment.ts";
import { fulfil } from "../../../lib/fulfil.ts";
import { claimGifts, handleFor, holdGift, ownerOf } from "../../../lib/gifts.ts";
import { paymentFromTx } from "../../../lib/onchain.ts";
import { deps } from "../../../lib/server.ts";

export const runtime = "nodejs";
export const maxDuration = 60;

// Anyone may call this with a transaction hash. That is safe: the payment is
// read from the chain, not from the caller, and each payment is delivered once.
export async function POST(req: Request) {
  const body = (await req.json().catch(() => null)) as { txHash?: string } | null;
  const txHash = body?.txHash ?? "";
  if (!/^0x[0-9a-fA-F]{64}$/.test(txHash)) return NextResponse.json({ error: "bad_tx" }, { status: 400 });

  const d = deps();
  if (!d) return NextResponse.json({ error: "not_ready" }, { status: 503 });

  const payment = await paymentFromTx(txHash as Hex);
  if (!payment) return NextResponse.json({ error: "no_payment" }, { status: 404 });

  // Paid to an X handle: keep it until they sign in, or pass it on if they already have.
  const handle = await handleFor(d.store, payment.recipient);
  if (handle) {
    const held = await holdGift(payment, handle, d);
    if (held.state === "busy") return NextResponse.json({ state: "busy" }, { status: 409 });
    const owner = await ownerOf(d.store, handle);
    if (owner) await claimGifts({ handle, ...owner }, d).catch(() => {});
    return NextResponse.json({ state: "done", outcome: "held", handle, joined: Boolean(owner) });
  }

  const result = await fulfil(payment, { ...d, selfPayers: [DEPLOYMENT.vadoZap] });
  if (result.state === "done") {
    return NextResponse.json({
      state: "done",
      outcome: result.record.outcome,
      creditedUsd: result.record.cents / 100,
      newSim: result.record.newSim,
      wallet: result.record.wallet,
    });
  }
  const status = result.state === "busy" ? 409 : result.state === "review" ? 202 : 502;
  return NextResponse.json({ state: result.state }, { status });
}
