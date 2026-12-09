"use client";
import { PrivyProvider, usePrivy, useWallets } from "@privy-io/react-auth";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { defineChain } from "viem";
import { MAINNET } from "../../../lib/chain.ts";

const robinhood = defineChain({
  id: MAINNET.id,
  name: MAINNET.name,
  nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 },
  rpcUrls: { default: { http: [MAINNET.rpcUrl] } },
  blockExplorers: { default: { name: "Blockscout", url: MAINNET.explorerUrl } },
});

const money = (n: number) => `$${n.toFixed(2)}`;
const day = (iso: string) => new Date(iso).toLocaleString(undefined, { weekday: "long", day: "numeric", month: "long", hour: "numeric", minute: "2-digit" });
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

interface Result { usd: number; delivered: number; waiting: number; opensAt: string | null; newSim: boolean; empty: boolean; notes: string[] }

export function LinkClaim(p: { appId: string; code: string; usd: number; opensAt: string | null }) {
  return (
    <PrivyProvider
      appId={p.appId}
      config={{
        loginMethods: ["email", "twitter"],
        embeddedWallets: { ethereum: { createOnLogin: "all-users" } },
        defaultChain: robinhood,
        supportedChains: [robinhood],
        appearance: { theme: "light", accentColor: "#3B4FD2", showWalletLoginFirst: false },
      }}
    >
      <Inner {...p} />
    </PrivyProvider>
  );
}

function Inner({ code, usd, opensAt }: { code: string; usd: number; opensAt: string | null }) {
  const { ready, authenticated, login, getAccessToken } = usePrivy();
  const { wallets } = useWallets();
  const hasWallet = wallets.some((w) => w.walletClientType === "privy");
  const [result, setResult] = useState<Result | null>(null);
  const [error, setError] = useState<string | null>(null);
  const started = useRef(false);

  useEffect(() => {
    if (!ready || !authenticated || !hasWallet || started.current) return;
    started.current = true;
    (async () => {
      for (let i = 0; i < 8; i++) {
        const res = await fetch("/api/linkclaim", {
          method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ token: await getAccessToken(), code }),
        });
        if (res.ok) return setResult((await res.json()) as Result);
        if (res.status === 403) return setError("Someone else already opened this link. Each link can only be opened once.");
        if (res.status !== 409) break;
        await wait(2000);
      }
      setError("We couldn't open it just now. Try again in a minute.");
    })().catch(() => setError("We couldn't open it just now. Try again in a minute."));
  }, [ready, authenticated, hasWallet, getAccessToken, code]);

  if (result) {
    const later = result.opensAt && result.delivered === 0;
    return (
      <section className="gift-page">
        {result.empty ? (
          <h1 className="gift-h">Nothing here<span className="gift-soft">This link is empty, or still on its way.</span></h1>
        ) : later ? (
          <h1 className="gift-h">It's yours<span className="gift-soft">It opens {day(result.opensAt!)}.</span></h1>
        ) : (
          <h1 className="gift-h">{money(result.usd)} of data<span className="gift-soft">is yours.</span></h1>
        )}
        {result.notes[0] && <p className="gift-p">"{result.notes[0]}"</p>}
        <p className="gift-p">{later ? "We'll put it on your eSIM the moment it opens. Install your eSIM now so it's ready." : "It works in 210+ countries. Install your eSIM and you're connected."}</p>
        <Link className="btn btn-primary btn-wide" href="/app">Install your eSIM</Link>
      </section>
    );
  }

  return (
    <section className="gift-page">
      <h1 className="gift-h">
        {usd > 0 ? `${money(usd)} of mobile data` : "Mobile data"}
        <span className="gift-soft">from someone who likes you.</span>
      </h1>
      <p className="gift-p">
        {opensAt ? `It opens ${day(opensAt)}, but you can claim it now so nobody else can.` : "One eSIM that works in 210+ countries. No card, no plan, no catch."}
      </p>
      {error ? <p className="gift-p">{error}</p> : null}
      <button className="btn btn-primary btn-wide" onClick={() => login()} disabled={!ready || (authenticated && !error)}>
        {authenticated && !error ? "Opening…" : "Open it"}
      </button>
      <p className="gift-p">Sign in with your email or X. We make a wallet for you, so there's nothing to set up.</p>
    </section>
  );
}
