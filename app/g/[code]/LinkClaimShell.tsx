"use client";
import dynamic from "next/dynamic";

const LinkClaim = dynamic(() => import("./LinkClaim.tsx").then((m) => m.LinkClaim), {
  ssr: false,
  loading: () => <p className="gift-p">…</p>,
});

export function LinkClaimShell(p: { appId: string | null; code: string; usd: number; opensAt: string | null }) {
  if (!p.appId) {
    return (
      <section className="gift-page">
        <h1 className="gift-h">Not open yet<span className="gift-soft">Check back soon.</span></h1>
      </section>
    );
  }
  return <LinkClaim {...p} appId={p.appId} />;
}
