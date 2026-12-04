import { headers } from "next/headers";
import { NextResponse } from "next/server";
import { isCountryCode } from "../../../lib/countries.ts";
import { DEPLOYMENT } from "../../../lib/deployment.ts";
import { MAINNET } from "../../../lib/chain.ts";
import { operatorAddress } from "../../../lib/operator.ts";
import { missing } from "../../../lib/server.ts";
import { xConfig } from "../../../lib/xauth.ts";

export const dynamic = "force-dynamic";

export async function GET() {
  const m = missing();
  const geo = (await headers()).get("x-vercel-ip-country") ?? "";
  return NextResponse.json({
    ready: m.length === 0,
    country: isCountryCode(geo) ? geo.toUpperCase() : null,
    missing: m,
    chain: { id: MAINNET.id, name: MAINNET.name, rpcUrl: MAINNET.rpcUrl, explorerUrl: MAINNET.explorerUrl },
    contracts: DEPLOYMENT,
    // auto top-up is offered once the operator wallet is configured
    operator: operatorAddress(),
    // sending to an X handle is offered once sign in with X is set up
    x: xConfig() !== null,
  });
}
