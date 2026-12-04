"use client";
import { PrivyProvider, usePrivy, useWallets } from "@privy-io/react-auth";
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { defineChain, toHex } from "viem";
import { MAINNET } from "../../lib/chain.ts";
import { linkMessage } from "../../lib/signin.ts";

const robinhood = defineChain({
  id: MAINNET.id,
  name: MAINNET.name,
  nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 },
  rpcUrls: { default: { http: [MAINNET.rpcUrl] } },
  blockExplorers: { default: { name: "Blockscout", url: MAINNET.explorerUrl } },
});

interface Result { handle: string; wallet: string; linked: boolean; delivered: number; usd: number; waiting: number; newSim: boolean }
interface Account { sim: { installUrl: string | null; qr: string | null } | null; balanceUsd?: number | null }

const usd = (n: number) => `$${n.toFixed(2)}`;
const short = (a: string) => `${a.slice(0, 6)}…${a.slice(-4)}`;
type Eth = { request(a: { method: string; params?: unknown[] }): Promise<unknown> };
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

export function Claim({ appId }: { appId: string }) {
  return (
    <PrivyProvider
      appId={appId}
      config={{
        loginMethods: ["twitter"],
        embeddedWallets: { ethereum: { createOnLogin: "all-users" } },
        defaultChain: robinhood,
        supportedChains: [robinhood],
        appearance: { theme: "light", accentColor: "#3B4FD2", showWalletLoginFirst: false },
      }}
    >
      <Inner />
    </PrivyProvider>
  );
}

function Inner() {
  const { ready, authenticated, login, logout, getAccessToken } = usePrivy();
  const { wallets } = useWallets();
  const hasWallet = wallets.some((w) => w.walletClientType === "privy");
  const [result, setResult] = useState<Result | null>(null);
  const [account, setAccount] = useState<Account | null>(null);
  const [error, setError] = useState<string | null>(null);
  const started = useRef(false);

  useEffect(() => {
    if (!ready || !authenticated || !hasWallet || started.current) return;
    started.current = true;
    (async () => {
      setError(null);
      for (let i = 0; i < 8; i++) {
        const token = await getAccessToken();
        const res = await fetch("/api/claim", {
          method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ token }),
        });
        if (res.ok) {
          setResult((await res.json()) as Result);
          const acc = await fetch("/api/account", { cache: "no-store" });
          if (acc.ok) setAccount((await acc.json()) as Account);
          return;
        }
        if (res.status === 403) {
          const j = (await res.json().catch(() => null)) as { handle?: string } | null;
          setError(`@${j?.handle ?? "this handle"} was already claimed by a different X account. Message us on X and we'll sort it out.`);
          return;
        }
        // 409: the wallet is still being made, or another request is delivering
        if (res.status !== 409) break;
        await wait(2000);
      }
      setError("We couldn't check your data just now. Refresh the page to try again.");
    })().catch(() => setError("We couldn't check your data just now. Refresh the page to try again."));
  }, [ready, authenticated, hasWallet, getAccessToken]);

  const [linking, setLinking] = useState(false);
  const [linkNote, setLinkNote] = useState<string | null>(null);

  // Move the eSIM to a wallet they control, so they can top it up themselves.
  async function link() {
    const eth = (window as unknown as { ethereum?: Eth }).ethereum;
    if (!eth || !result) {
      setLinkNote("No wallet found in this browser. Open vado.digital/claim inside your wallet app's browser, sign in with X there, then link.");
      return;
    }
    setLinking(true);
    setLinkNote(null);
    try {
      const [addr] = (await eth.request({ method: "eth_requestAccounts" })) as string[];
      if (!addr) throw new Error("no account");
      const issuedAt = Date.now();
      const signature = await eth.request({ method: "personal_sign", params: [toHex(linkMessage(addr, result.handle, issuedAt)), addr] });
      const res = await fetch("/api/link", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token: await getAccessToken(), wallet: addr, issuedAt, signature }),
      });
      const j = (await res.json().catch(() => null)) as { wallet?: string; error?: string } | null;
      if (res.ok && j?.wallet) setResult({ ...result, wallet: j.wallet, linked: true });
      else {
        setLinkNote(
          j?.error === "has_sim" ? "That wallet already has its own Vado eSIM. Link a different wallet."
            : j?.error === "bad_signature" ? "The signature didn't match that wallet. Try again."
            : "Linking didn't work. Try again in a moment.",
        );
      }
    } catch (e) {
      setLinkNote(/rejected|denied/i.test(String(e)) ? "You cancelled that in your wallet." : "Linking didn't work. Try again in a moment.");
    } finally {
      setLinking(false);
    }
  }

  async function signOut() {
    await fetch("/api/session", { method: "DELETE" }).catch(() => {});
    await logout();
    started.current = false;
    setResult(null);
    setAccount(null);
    setError(null);
  }

  if (!ready) return <p className="muted">Loading…</p>;

  if (!authenticated) {
    return (
      <section className="panel">
        <h1 className="claim-title">Someone sent you data.</h1>
        <p className="muted">Sign in with X to get it. It's one eSIM that works in every country we cover. You don't need a wallet or any crypto.</p>
        <button className="btn btn-primary btn-wide" onClick={login}>Sign in with X</button>
      </section>
    );
  }

  if (error) {
    return (
      <section className="panel">
        <h1 className="claim-title">That didn't work.</h1>
        <p className="muted">{error}</p>
        <button className="btn btn-ghost btn-wide" onClick={signOut}>Sign out</button>
      </section>
    );
  }

  if (!result) return <section className="panel"><p className="muted">Checking for data sent to you…</p></section>;

  const sim = account?.sim ?? null;
  return (
    <section className="panel">
      <h1 className="claim-title">
        {result.delivered > 0 ? `You've got ${usd(result.usd)} of data.` : sim ? "Your Vado eSIM" : "Nothing here yet."}
      </h1>
      {!sim && (
        <p className="muted">
          {result.waiting > 0
            ? "Your data is on its way. Refresh this page in a minute."
            : `Nobody has sent data to @${result.handle} yet. When they do, sign in here to get it.`}
        </p>
      )}
      {sim && (
        <>
          {typeof account?.balanceUsd === "number" && <p className="muted">Balance: {usd(account.balanceUsd)}. It never expires.</p>}
          {sim.installUrl && <a className="btn btn-primary btn-wide" href={sim.installUrl}>Install on this iPhone</a>}
          {sim.qr && (
            <details className="claim-qr">
              <summary>On Android or another phone? Scan a code instead</summary>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={sim.qr} alt="eSIM install code" width={220} height={220} />
            </details>
          )}
          <div className="callout">
            <strong>Turn on Data Roaming for this line</strong>
            <p>Your Vado eSIM connects through local networks everywhere, including at home, so it only works with Data Roaming on. It costs nothing extra.</p>
          </div>
          {result.waiting > 0 && <p className="muted">Some of your data is still being added. Refresh this page in a minute.</p>}
        </>
      )}
      {result.linked ? (
        <div className="claim-link">
          <p className="muted">Linked to your wallet {short(result.wallet)}. Top up, send data and see your usage in your account.</p>
          <Link className="btn btn-primary btn-wide" href="/app">Open my account</Link>
        </div>
      ) : sim ? (
        <div className="claim-link">
          <strong>Want to top up yourself?</strong>
          <p className="muted">Link your own wallet. Your eSIM and balance move to it, and you can top up with USDG or stocks from your account. The eSIM on your phone stays the same.</p>
          <button className="btn btn-ghost btn-wide" onClick={link} disabled={linking}>{linking ? "Check your wallet…" : "Link a wallet"}</button>
          {linkNote && <p className="hint" role="status">{linkNote}</p>}
        </div>
      ) : null}
      <p className="muted claim-who">Signed in as @{result.handle}</p>
      <button className="btn btn-ghost btn-wide" onClick={signOut}>Sign out</button>
    </section>
  );
}
