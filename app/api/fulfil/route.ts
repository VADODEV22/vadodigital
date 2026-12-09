import { NextResponse } from "next/server";
import type { Hex } from "viem";
import { DEPLOYMENT, SELF_PAYERS } from "../../../lib/deployment.ts";
import { fulfil } from "../../../lib/fulfil.ts";
import { claimGifts, handleFor, holdGift, ownerOf } from "../../../lib/gifts.ts";
import { paymentsFromTx } from "../../../lib/onchain.ts";
import { awardPayment, recordGift } from "../../../lib/rewards.ts";
import { deps } from "../../../lib/server.ts";
import type { Store } from "../../../lib/store.ts";
import { feeBpsFor, vdTier } from "../../../lib/vd.ts";
import type { PaymentEvent } from "../../../lib/fulfil.ts";

// VDX points and the givers' board. Both run once per payment and must never
// get in the way of the data itself, so any failure here is ignored.
async function afterPaid(store: Store, p: PaymentEvent, toHandle: boolean) {
  const payer = p.payer.toLowerCase();
  const self = !toHandle && (payer === p.recipient.toLowerCase() || SELF_PAYERS.some((x) => x.toLowerCase() === payer));
  const usd = Number(p.amountUnits) / 1e6;
  const pid = String(p.id);
  await awardPayment(store, { pid, payer, recipient: p.recipient, usd, self }, (w) => vdTier(store, w)).catch(() => {});
  if (!self) await recordGift(store, pid, payer, usd).catch(() => {});
}
const holderFee = async (store: Store, wallet: string) => feeBpsFor(await vdTier(store, wallet).catch(() => 0));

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

  const payments = await paymentsFromTx(txHash as Hex);
  const payment = payments[0];
  if (!payment) return NextResponse.json({ error: "no_payment" }, { status: 404 });

  // A bulk send: many gifts in one transaction. Each is handled exactly once, so
  // if this is interrupted the same call can simply be made again.
  if (payments.length > 1) {
    let held = 0;
    let delivered = 0;
    for (const p of payments) {
      const h = await handleFor(d.store, p.recipient);
      if (h) {
        const r = await holdGift(p, h, d);
        if (r.state === "busy") return NextResponse.json({ state: "busy" }, { status: 409 });
        const owner = await ownerOf(d.store, h);
        if (owner) await claimGifts({ handle: h, ...owner }, d).catch(() => {});
        await afterPaid(d.store, p, true);
        held += 1;
      } else {
        const r = await fulfil(p, { ...d, feeBps: await holderFee(d.store, p.recipient), selfPayers: SELF_PAYERS });
        if (r.state === "done") await afterPaid(d.store, p, false);
        if (r.state === "busy") return NextResponse.json({ state: "busy" }, { status: 409 });
        if (r.state === "retry") return NextResponse.json({ state: "retry" }, { status: 502 });
        if (r.state === "review") return NextResponse.json({ state: "review" }, { status: 202 });
        delivered += 1;
      }
    }
    return NextResponse.json({ state: "done", outcome: "bulk", count: payments.length, held, delivered });
  }

  // Paid to an X handle: keep it until they sign in, or pass it on if they already have.
  const handle = await handleFor(d.store, payment.recipient);
  if (handle) {
    const held = await holdGift(payment, handle, d);
    if (held.state === "busy") return NextResponse.json({ state: "busy" }, { status: 409 });
    const owner = await ownerOf(d.store, handle);
    if (owner) await claimGifts({ handle, ...owner }, d).catch(() => {});
    await afterPaid(d.store, payment, true);
    return NextResponse.json({ state: "done", outcome: "held", handle, joined: Boolean(owner) });
  }

  const result = await fulfil(payment, { ...d, feeBps: await holderFee(d.store, payment.recipient), selfPayers: SELF_PAYERS });
  if (result.state === "done") {
    await afterPaid(d.store, payment, false);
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
