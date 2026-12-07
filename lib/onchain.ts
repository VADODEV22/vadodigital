// Server-side reads from Robinhood Chain.
import { createPublicClient, http, parseEventLogs, type Hex } from "viem";
import { vadoBatchAbi, vadoPayAbi } from "./abi.ts";
import { MAINNET } from "./chain.ts";
import { DEPLOYMENT } from "./deployment.ts";
import type { PaymentEvent } from "./fulfil.ts";

export function publicClient() {
  return createPublicClient({ transport: http(process.env.RPC_URL ?? MAINNET.rpcUrl) });
}

/**
 * Read every Vado payment made by a transaction. A bulk send makes many.
 * Empty if there are none, or the transaction failed.
 */
export async function paymentsFromTx(txHash: Hex): Promise<PaymentEvent[]> {
  const client = publicClient();
  const receipt = await client.getTransactionReceipt({ hash: txHash }).catch(() => null);
  if (!receipt || receipt.status !== "success") return [];

  // Only trust events emitted by our own contracts.
  const from = (addr: string | null) => receipt.logs.filter((l) => addr !== null && l.address.toLowerCase() === addr.toLowerCase());
  const logs = parseEventLogs({ abi: vadoPayAbi, eventName: "Payment", logs: from(DEPLOYMENT.vadoPay) });

  // A bulk send pays through the batch helper, which names the wallet that really paid.
  const [sent] = parseEventLogs({ abi: vadoBatchAbi, eventName: "BatchSent", logs: from(DEPLOYMENT.vadoBatch) });
  const batch = DEPLOYMENT.vadoBatch?.toLowerCase();

  return logs.map((log) => {
    const a = log.args;
    const payer = sent && batch && a.payer.toLowerCase() === batch ? sent.args.sender : a.payer;
    return { id: a.id, payer, recipient: a.recipient, kind: Number(a.kind), amountUnits: a.amount, simFeeUnits: a.simFeePaid, txHash };
  });
}

/** Read the Vado payment made by a transaction. Null if there is none (or it failed). */
export async function paymentFromTx(txHash: Hex): Promise<PaymentEvent | null> {
  const client = publicClient();
  const receipt = await client.getTransactionReceipt({ hash: txHash }).catch(() => null);
  if (!receipt || receipt.status !== "success") return null;

  // Only trust events emitted by our own contract.
  const ours = receipt.logs.filter((l) => l.address.toLowerCase() === DEPLOYMENT.vadoPay.toLowerCase());
  const [log] = parseEventLogs({ abi: vadoPayAbi, eventName: "Payment", logs: ours });
  if (!log) return null;
  const a = log.args;
  return {
    id: a.id, payer: a.payer, recipient: a.recipient, kind: Number(a.kind),
    amountUnits: a.amount, simFeeUnits: a.simFeePaid, txHash,
  };
}
