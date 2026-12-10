"use client";
import dynamic from "next/dynamic";

export interface DropProps { code: string; share: number; n: number; left: number; funded: boolean; note: string | null }

const DropClaim = dynamic(() => import("./DropClaim.tsx").then((m) => m.DropClaim), {
  ssr: false,
  loading: () => <p className="gift-p">…</p>,
});

export function DropClaimShell(p: DropProps & { appId: string | null }) {
  if (!p.appId) {
    return (
      <section className="gift-page">
        <h1 className="gift-h">Not open yet<span className="gift-soft">Check back soon.</span></h1>
      </section>
    );
  }
  return <DropClaim {...p} appId={p.appId} />;
}
