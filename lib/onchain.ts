// Server-side reads from Robinhood Chain.
import { createPublicClient, http, parseEventLogs, type Hex } from "viem";
import { vadoPayAbi } from "./abi.ts";
import { MAINNET } from "./chain.ts";
import { DEPLOYMENT } from "./deployment.ts";
import type { PaymentEvent } from "./fulfil.ts";

export function publicClient() {
  return createPublicClient({ transport: http(process.env.RPC_URL ?? MAINNET.rpcUrl) });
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
