"use client";
import { useState } from "react";

import { roamingNumbers } from "../../lib/roaming.ts";

const money = (n: number) => `$${n.toFixed(2)}`;

async function drawCard(n: ReturnType<typeof roamingNumbers>): Promise<Blob | null> {
  const W = 1600, H = 900, c = document.createElement("canvas");
  c.width = W; c.height = H;
  const g = c.getContext("2d");
  if (!g) return null;
  await document.fonts.ready.catch(() => {});
  const font = getComputedStyle(document.body).fontFamily || "sans-serif";
  g.fillStyle = "#0c0a1c"; g.fillRect(0, 0, W, H);
  const glow = (x: number, y: number, r: number, a: number, col: string) => {
    const gr = g.createRadialGradient(x, y, 0, x, y, r); gr.addColorStop(0, `rgba(${col},${a})`); gr.addColorStop(1, `rgba(${col},0)`);
    g.fillStyle = gr; g.fillRect(0, 0, W, H);
  };
  glow(800, 430, 760, 0.34, "91,112,242"); glow(1180, 720, 600, 0.24, "124,92,255");
  g.textAlign = "center"; g.textBaseline = "alphabetic";
  g.fillStyle = "#b9b2ff"; g.font = `500 64px ${font}`;
  g.fillText("I skipped roaming and saved", W / 2, 250);
  g.fillStyle = "#f4f2ff"; g.font = `600 230px ${font}`;
  g.fillText(money(n.saved), W / 2, 490);
  g.fillStyle = "#b9b2ff"; g.font = `500 52px ${font}`;
  g.fillText(`${n.days} ${n.days === 1 ? "day" : "days"} online. ${money(n.vado)} with Vado, not ${money(n.roaming)}.`, W / 2, 600);
  // the Vado mark
  g.save(); g.translate(W / 2 - 40, 700); g.scale(0.8, 0.8);
  g.strokeStyle = "#f4f2ff"; g.lineWidth = 13; g.lineJoin = "round"; g.lineCap = "round";
  g.stroke(new Path2D("M 35,12 L 62,12 L 88,38 L 88,65 A 23 23 0 0 1 65,88 L 35,88 A 23 23 0 0 1 12,65 L 12,35 A 23 23 0 0 1 35,12 Z"));
  g.restore();
  return new Promise((r) => c.toBlob((b) => r(b), "image/png"));
}

export function RoamingCard({ days }: { days: { d: string; usd: number }[] }) {
  const n = roamingNumbers(days);
  const [busy, setBusy] = useState(false);
  if (n.days === 0) return null;
  async function share() {
    setBusy(true);
    try {
      const blob = await drawCard(n);
      if (!blob) return;
      const file = new File([blob], "vado-roaming.png", { type: "image/png" });
      const text = `I skipped roaming and saved ${money(n.saved)} with @vadodigital`;
      if (navigator.canShare?.({ files: [file] })) {
        await navigator.share({ files: [file], text }).catch(() => {});
      } else {
        const a = document.createElement("a");
        a.href = URL.createObjectURL(blob); a.download = "vado-roaming.png"; a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 5000);
      }
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="panel roam">
      <h2 className="panel-title">Roaming vs Vado</h2>
      <p className="roam-big">{money(n.saved)} saved</p>
      <p className="muted">You were online {n.days} {n.days === 1 ? "day" : "days"} in the last 60. A $12 carrier day pass would have cost {money(n.roaming)}. Vado cost {money(n.vado)}.</p>
      <button className="btn btn-ghost btn-wide" onClick={share} disabled={busy}>{busy ? "Making your card…" : "Share my card"}</button>
    </section>
  );
}
