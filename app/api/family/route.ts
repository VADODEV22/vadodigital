import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { erc20Abi, vadoFamilyAbi } from "../../../lib/abi.ts";
import { DEPLOYMENT } from "../../../lib/deployment.ts";
import { addPayer, lastFor } from "../../../lib/family.ts";
import { getSim } from "../../../lib/fulfil.ts";
import { cleanHandle, ownerOf } from "../../../lib/gifts.ts";
import { publicClient } from "../../../lib/onchain.ts";
import { deps } from "../../../lib/server.ts";
import { COOKIE, readToken } from "../../../lib/session.ts";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const usd = (units: bigint) => Number(units) / 1e6;
const isAddr = (s: string) => /^0x[0-9a-fA-F]{40}$/.test(s);

// The signed-in wallet's family plan, or ?find=@handle to turn a handle into the wallet it uses on Vado.
export async function GET(req: Request) {
  const wallet = readToken((await cookies()).get(COOKIE)?.value) as `0x${string}` | null;
  if (!wallet) return NextResponse.json({ error: "signed_out" }, { status: 401 });
  const d = deps();
  const find = new URL(req.url).searchParams.get("find");
  if (find !== null) {
    const raw = find.trim();
    if (isAddr(raw)) return NextResponse.json({ wallet: raw.toLowerCase(), handle: d ? await d.store.get(`xname:${raw.toLowerCase()}`) : null });
    const h = cleanHandle(raw);
    if (!h) return NextResponse.json({ error: "bad_input" }, { status: 400 });
    const owner = d ? await ownerOf(d.store, h) : null;
    if (!owner) return NextResponse.json({ error: "not_on_vado", handle: h }, { status: 404 });
    return NextResponse.json({ wallet: owner.wallet.toLowerCase(), handle: h });
  }
  if (!DEPLOYMENT.vadoFamily) return NextResponse.json({ live: false });
  const c = publicClient();
  const fam = { address: DEPLOYMENT.vadoFamily, abi: vadoFamilyAbi } as const;
  try {
    const [list, allowance] = await Promise.all([
      c.readContract({ ...fam, functionName: "membersOf", args: [wallet] }),
      c.readContract({ address: DEPLOYMENT.usdg, abi: erc20Abi, functionName: "allowance", args: [wallet, DEPLOYMENT.vadoFamily] }),
    ]);
    const members = await Promise.all(list.map(async (m) => {
      const [r, room] = await Promise.all([
        c.readContract({ ...fam, functionName: "memberOf", args: [wallet, m] }),
        c.readContract({ ...fam, functionName: "room", args: [wallet, m] }),
      ]);
      const addr = m.toLowerCase();
      const sim = d ? await getSim(d.store, addr).catch(() => null) : null;
      const live = sim && d ? await d.supplier.getSim(sim.iccid).catch(() => null) : null;
      return {
        address: addr,
        handle: d ? await d.store.get(`xname:${addr}`).catch(() => null) : null,
        amount: usd(r[0]), cap: usd(r[1]), room: usd(room),
        hasSim: Boolean(sim), dataUsd: live ? Math.max(0, live.balanceUsd) : null,
        last: d ? await lastFor(d.store, wallet, addr).catch(() => null) : null,
      };
    }));
    return NextResponse.json({ live: true, contract: DEPLOYMENT.vadoFamily, allowance: usd(allowance), members });
  } catch {
    return NextResponse.json({ error: "chain" }, { status: 502 });
  }
}

// After adding someone: put the payer on the list the scheduled job checks.
export async function POST() {
  const wallet = readToken((await cookies()).get(COOKIE)?.value) as `0x${string}` | null;
  if (!wallet) return NextResponse.json({ error: "signed_out" }, { status: 401 });
  const d = deps();
  if (!d || !DEPLOYMENT.vadoFamily) return NextResponse.json({ error: "not_ready" }, { status: 503 });
  const list = await publicClient().readContract({ address: DEPLOYMENT.vadoFamily, abi: vadoFamilyAbi, functionName: "membersOf", args: [wallet] }).catch(() => null);
  if (!list) return NextResponse.json({ error: "chain" }, { status: 502 });
  if (list.length > 0) await addPayer(d.store, wallet);
  return NextResponse.json({ ok: true, members: list.length });
}
