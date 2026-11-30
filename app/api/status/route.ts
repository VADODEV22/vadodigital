import { NextResponse } from "next/server";
import { DEPLOYMENT } from "../../../lib/deployment.ts";
import { MAINNET } from "../../../lib/chain.ts";
import { missing } from "../../../lib/server.ts";

export const dynamic = "force-dynamic";

export async function GET() {
  const m = missing();
  return NextResponse.json({
    ready: m.length === 0,
    missing: m,
    chain: { id: MAINNET.id, name: MAINNET.name, rpcUrl: MAINNET.rpcUrl, explorerUrl: MAINNET.explorerUrl },
    contracts: DEPLOYMENT,
  });
}
