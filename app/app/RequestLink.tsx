"use client";
import { useState } from "react";

// A "top me up" link anyone can pay from their own wallet.
export function RequestLink({ handle, wallet }: { handle: string | null; wallet: string }) {
  const [amt, setAmt] = useState("10");
  const [msg, setMsg] = useState("");
  const [copied, setCopied] = useState(false);
  const who = handle ? `@${handle}` : wallet;
  const q = new URLSearchParams({ ...(Number(amt) >= 2 ? { a: amt } : {}), ...(msg.trim() ? { m: msg.trim() } : {}) }).toString();
  const url = `https://vado.digital/r/${encodeURIComponent(who)}${q ? `?${q}` : ""}`;
  const text = `Top up my data? It works anywhere: ${url}`;
  return (
    <section className="panel">
      <h2 className="panel-title">Ask someone to top you up</h2>
      <div className="row">
        <label className="field-sm">Amount<input inputMode="decimal" value={amt} onChange={(e) => setAmt(e.target.value.replace(/[^0-9.]/g, "").slice(0, 5))} aria-label="Amount to ask for" /></label>
        <label className="field-sm">What it's for<input value={msg} onChange={(e) => setMsg(e.target.value.slice(0, 60))} placeholder="My trip to Lisbon" aria-label="What it's for" /></label>
      </div>
      <div className="row">
        <button type="button" className="btn btn-ghost" onClick={() => { navigator.clipboard?.writeText(url).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1500); }).catch(() => {}); }}>{copied ? "Copied" : "Copy link"}</button>
        <a className="btn btn-ghost" href={`https://wa.me/?text=${encodeURIComponent(text)}`} target="_blank" rel="noopener">WhatsApp</a>
        <a className="btn btn-ghost" href={`https://x.com/intent/post?text=${encodeURIComponent(text)}`} target="_blank" rel="noopener">X</a>
      </div>
      <p className="muted">Anyone with the link can pay it from their wallet. It lands straight on your eSIM.</p>
    </section>
  );
}
