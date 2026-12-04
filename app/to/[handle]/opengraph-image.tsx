import { ImageResponse } from "next/og";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { cleanHandle, pendingTotal } from "../../../lib/gifts.ts";
import { storeFromEnv } from "../../../lib/store.ts";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";
export const alt = "Someone sent you internet on Vado";

const SIM = "M 35,12 L 62,12 L 88,38 L 88,65 A 23 23 0 0 1 65,88 L 35,88 A 23 23 0 0 1 12,65 L 12,35 A 23 23 0 0 1 35,12 Z";

// The picture X shows when this handle's gift link is posted.
export default async function Image({ params }: { params: Promise<{ handle: string }> }) {
  const handle = cleanHandle(decodeURIComponent((await params).handle)) ?? "you";
  const store = storeFromEnv();
  const usd = store ? (await pendingTotal(store, handle).catch(() => ({ usd: 0 }))).usd : 0;
  const font = await readFile(join(process.cwd(), "app/fonts/Outfit-Medium.ttf"));
  const big = handle.length > 11 ? 92 : 112;

  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", background: "#1F1E1C", color: "#F2F1EC", fontFamily: "Outfit", padding: "64px 72px", position: "relative" }}>
        <div style={{ display: "flex", flexDirection: "column", justifyContent: "center", flex: 1 }}>
          <div style={{ fontSize: big, lineHeight: 1.02, letterSpacing: "-0.04em", color: "#A3BAFE" }}>{usd > 0 ? `@${handle},` : `@${handle}`}</div>
          <div style={{ fontSize: big, lineHeight: 1.02, letterSpacing: "-0.04em", display: "flex", flexDirection: "column" }}>
            <span>{usd > 0 ? "someone sent" : "has 0 GB"}</span>
            <span>{usd > 0 ? "you internet." : "waiting. Tragic."}</span>
          </div>
        </div>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "center", width: 360 }}>
          <div style={{ display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", width: 330, height: 420, borderRadius: 40, background: "#F2F1EC", transform: "rotate(7deg)", boxShadow: "0 40px 90px rgba(0,0,0,0.5)" }}>
            <svg width="190" height="190" viewBox="0 0 100 100"><path d={SIM} fill="#3B4FD2" /></svg>
            <div style={{ marginTop: 18, fontSize: 64, letterSpacing: "-0.03em", color: "#1F1E1C" }}>{usd > 0 ? `$${usd.toFixed(usd % 1 ? 2 : 0)}` : "0 GB"}</div>
          </div>
        </div>
      </div>
    ),
    { ...size, fonts: [{ name: "Outfit", data: font, weight: 500, style: "normal" }] },
  );
}
