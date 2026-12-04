"use client";
import dynamic from "next/dynamic";
import Link from "next/link";
import { SimMark } from "../components/SimMark.tsx";

// The sign-in code is large, so it only loads on this page, in the browser.
const Claim = dynamic(() => import("./Claim.tsx").then((m) => m.Claim), {
  ssr: false,
  loading: () => <p className="muted">Loading…</p>,
});

export function ClaimShell({ appId }: { appId: string | null }) {
  return (
    <main className="claim-main">
      <Link href="/" className="claim-logo" aria-label="Vado home"><SimMark size={44} /></Link>
      {appId ? <Claim appId={appId} /> : (
        <section className="panel">
          <h1 className="claim-title">Not open yet.</h1>
          <p className="muted">Getting data through your X handle is coming soon.</p>
        </section>
      )}
    </main>
  );
}
