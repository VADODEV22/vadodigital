import { NextResponse } from "next/server";
import { isAddress } from "viem";
import { MAINNET } from "../../../lib/chain.ts";

export const runtime = "nodejs";

interface Row {
  value?: string;
  token?: { address?: string; address_hash?: string; name?: string | null; symbol?: string | null; decimals?: string | null; type?: string };
}

// Stock tokens a wallet holds, read from the chain explorer.
export async function GET(req: Request) {
  const wallet = new URL(req.url).searchParams.get("wallet") ?? "";
  if (!isAddress(wallet)) return NextResponse.json({ error: "bad_wallet" }, { status: 400 });

  const r = await fetch(`${MAINNET.explorerUrl}/api/v2/addresses/${wallet}/token-balances`, { cache: "no-store" }).catch(() => null);
  if (!r || !r.ok) return NextResponse.json({ error: "explorer_unavailable" }, { status: 502 });
  const rows = (await r.json().catch(() => [])) as Row[];

  const tokens = (Array.isArray(rows) ? rows : [])
    .map((x) => ({
      address: x.token?.address_hash ?? x.token?.address ?? "",
      name: x.token?.name ?? "",
      symbol: x.token?.symbol ?? "",
      decimals: Number(x.token?.decimals ?? 18),
      balance: x.value ?? "0",
      type: x.token?.type ?? "",
    }))
    .filter((t) => t.type === "ERC-20" && isAddress(t.address) && /^\d+$/.test(t.balance) && BigInt(t.balance) > 0n)
    // Robinhood's stock tokens all carry this in their name
    .filter((t) => /robinhood token/i.test(t.name) && t.symbol)
    .map(({ type: _type, ...t }) => ({ ...t, name: t.name.replace(/\s*[•·-]\s*Robinhood Token\s*$/i, "") }))
    .sort((a, b) => a.symbol.localeCompare(b.symbol));

  return NextResponse.json({ tokens });
}
