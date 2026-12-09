import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { cleanNote, cleanOpensAt, saveNote, saveOpensAt } from "../../../lib/gifts.ts";
import { linkName, newCode, registerLink } from "../../../lib/links.ts";
import { COOKIE, readToken } from "../../../lib/session.ts";
import { storeFromEnv } from "../../../lib/store.ts";
import { xConfig } from "../../../lib/xauth.ts";

export const runtime = "nodejs";

// A new claim link. The sender pays its address like any gift, then shares the link.
export async function POST(req: Request) {
  const sender = readToken((await cookies()).get(COOKIE)?.value);
  if (!sender) return NextResponse.json({ error: "signed_out" }, { status: 401 });
  const store = storeFromEnv();
  if (!store || !xConfig()) return NextResponse.json({ error: "not_ready" }, { status: 503 });
  const body = (await req.json().catch(() => null)) as { note?: string; at?: string } | null;
  const code = newCode();
  const address = await registerLink(store, code);
  const note = cleanNote(body?.note ?? "");
  const opensAt = cleanOpensAt(body?.at ?? "");
  if (note) await saveNote(store, linkName(code), sender, note).catch(() => {});
  if (opensAt) await saveOpensAt(store, linkName(code), sender, opensAt).catch(() => {});
  return NextResponse.json({ code, address, url: `https://vado.digital/g/${code}` });
}
