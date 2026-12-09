import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { cleanHandle, cleanNote, cleanOpensAt, ownerOf, registerHandle, saveNote, saveOpensAt } from "../../../lib/gifts.ts";
import { COOKIE, readToken } from "../../../lib/session.ts";
import { storeFromEnv } from "../../../lib/store.ts";
import { xConfig } from "../../../lib/xauth.ts";

export const runtime = "nodejs";

// Gives the address to pay when sending data to an X handle. It only links a
// handle to its fixed stand-in address, so it is safe for anyone to call.
export async function POST(req: Request) {
  const body = (await req.json().catch(() => null)) as { handle?: string; handles?: string[]; note?: string; at?: string } | null;
  const opensAt = cleanOpensAt(body?.at ?? "");

  // many handles at once, for a bulk send
  if (Array.isArray(body?.handles)) {
    const list = [...new Set(body.handles.map((h) => cleanHandle(String(h))))];
    if (list.length === 0 || list.length > 50 || list.some((h) => h === null)) return NextResponse.json({ error: "bad_handle" }, { status: 400 });
    const store = storeFromEnv();
    if (!store || !xConfig()) return NextResponse.json({ error: "not_ready" }, { status: 503 });
    const note = cleanNote(body.note ?? "");
    const sender = note || opensAt ? readToken((await cookies()).get(COOKIE)?.value) : null;
    const people = [];
    for (const h of list as string[]) {
      people.push({ handle: h, address: await registerHandle(store, h) });
      if (note && sender) await saveNote(store, h, sender, note).catch(() => {});
      if (opensAt && sender) await saveOpensAt(store, h, sender, opensAt).catch(() => {});
    }
    return NextResponse.json({ people, noteSaved: Boolean(note && sender), timed: Boolean(opensAt && sender) });
  }

  const handle = cleanHandle(body?.handle ?? "");
  if (!handle) return NextResponse.json({ error: "bad_handle" }, { status: 400 });

  const store = storeFromEnv();
  if (!store || !xConfig()) return NextResponse.json({ error: "not_ready" }, { status: 503 });

  const address = await registerHandle(store, handle);

  // A note is kept only for a signed-in sender, so nobody can attach words to someone else's gift.
  const note = cleanNote(body?.note ?? "");
  const sender = note || opensAt ? readToken((await cookies()).get(COOKIE)?.value) : null;
  if (note && sender) await saveNote(store, handle, sender, note).catch(() => {});
  if (opensAt && sender) await saveOpensAt(store, handle, sender, opensAt).catch(() => {});

  return NextResponse.json({ handle, address, joined: Boolean(await ownerOf(store, handle)), noteSaved: Boolean(note && sender), timed: Boolean(opensAt && sender) });
}
