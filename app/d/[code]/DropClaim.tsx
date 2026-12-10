"use client";
import { PrivyProvider, usePrivy, useWallets } from "@privy-io/react-auth";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { defineChain } from "viem";
import { MAINNET } from "../../../lib/chain.ts";
import type { DropProps } from "./DropClaimShell.tsx";

const robinhood = defineChain({
  id: MAINNET.id,
  name: MAINNET.name,
  nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 },
  rpcUrls: { default: { http: [MAINNET.rpcUrl] } },
  blockExplorers: { default: { name: "Blockscout", url: MAINNET.explorerUrl } },
});

const money = (n: number) => `$${n.toFixed(2)}`;
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

const ERRORS: Record<string, string> = {
  gone: "Too late, every share has been claimed. Follow @vadodigital so you catch the next one.",
  already: "You already got your share of this one.",
  unfunded: "This drop hasn't been paid for yet. Try again in a minute.",
  x_only: "Drops are one per X account, so sign in with X to claim.",
  none: "This drop doesn't exist.",
};

export function DropClaim(p: DropProps & { appId: string }) {
  return (
    <PrivyProvider
      appId={p.appId}
      config={{
        loginMethods: ["twitter"],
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

function Inner({ code, share, n, left, funded, note }: DropProps) {
  const { ready, authenticated, login, logout, getAccessToken } = usePrivy();
  const { wallets } = useWallets();
  const hasWallet = wallets.some((w) => w.walletClientType === "privy");
  const [done, setDone] = useState<{ usd: number; newSim: boolean; left: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const started = useRef(false);

  useEffect(() => {
    if (!ready || !authenticated || !hasWallet || started.current) return;
    started.current = true;
    (async () => {
      for (let i = 0; i < 8; i++) {
        const res = await fetch("/api/dropclaim", {
          method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ token: await getAccessToken(), code }),
        });
        const j = (await res.json().catch(() => ({}))) as { usd?: number; newSim?: boolean; left?: number; error?: string };
        if (res.ok) return setDone({ usd: j.usd ?? share, newSim: Boolean(j.newSim), left: j.left ?? 0 });
        if (j.error === "x_only") { await logout().catch(() => {}); started.current = false; }
        if (j.error && ERRORS[j.error]) return setError(ERRORS[j.error]!);
        if (res.status !== 409) break;
        await wait(2000);
      }
      setError("We couldn't open it just now. Try again in a minute.");
    })().catch(() => setError("We couldn't open it just now. Try again in a minute."));
  }, [ready, authenticated, hasWallet, getAccessToken, logout, code, share]);

  if (done) {
    return (
      <section className="gift-page">
        <h1 className="gift-h">You got one<span className="gift-soft">{done.newSim ? "Your eSIM and data are ready." : `${money(done.usd)} of data is on your eSIM.`}</span></h1>
        <p className="gift-p">It works in 210+ countries. {done.left > 0 ? `${done.left} left for everyone else.` : "You got the last one."}</p>
        <Link className="btn btn-primary btn-wide" href="/app">{done.newSim ? "Install your eSIM" : "Open Vado"}</Link>
      </section>
    );
  }

  const gone = funded && left <= 0;
  return (
    <section className="gift-page">
      <h1 className="gift-h">
        {gone ? "All gone" : "A data drop"}
        <span className="gift-soft">{gone ? `All ${n} shares were claimed.` : funded ? `${left} of ${n} left. ${money(share)} each.` : "Landing any second."}</span>
      </h1>
      {note && !gone ? <p className="gift-p">"{note}"</p> : null}
      <p className="gift-p">{gone ? "Follow @vadodigital so you catch the next one." : "Mobile data that works in 210+ countries. First come, first served, one per X account."}</p>
      {error ? <p className="gift-p">{error}</p> : null}
      {!gone && (
        <button className="btn btn-primary btn-wide" onClick={() => login()} disabled={!ready || (authenticated && !error)}>
          {authenticated && !error ? "Claiming…" : "Claim with X"}
        </button>
      )}
    </section>
  );
}
