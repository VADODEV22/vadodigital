"use client";
import { PrivyProvider, usePrivy, useWallets } from "@privy-io/react-auth";
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { defineChain, toHex } from "viem";
import { MAINNET } from "../../lib/chain.ts";
import { fill, type Dict } from "../../lib/i18n.ts";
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

export function Claim({ appId, t }: { appId: string; t: Dict }) {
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
      <Inner t={t} />
    </PrivyProvider>
  );
}

function Inner({ t }: { t: Dict }) {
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
          setError(fill(t.taken, { h: j?.handle ?? "" }));
          return;
        }
        // 409: the wallet is still being made, or another request is delivering
        if (res.status !== 409) break;
        await wait(2000);
      }
      setError(t.claimFail);
    })().catch(() => setError(t.claimFail));
    // the wording is fixed at the moment the check starts
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, authenticated, hasWallet, getAccessToken]);

  const [linking, setLinking] = useState(false);
  const [linkNote, setLinkNote] = useState<string | null>(null);

  // Move the eSIM to a wallet they control, so they can top it up themselves.
  async function link() {
    const eth = (window as unknown as { ethereum?: Eth }).ethereum;
    if (!eth || !result) {
      setLinkNote(t.noWallet);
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
          j?.error === "has_sim" ? t.hasSim : j?.error === "bad_signature" ? t.badSig : t.linkFail,
        );
      }
    } catch (e) {
      setLinkNote(/rejected|denied/i.test(String(e)) ? t.cancelled : t.linkFail);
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

  if (!ready) return <p className="muted">{t.loading}</p>;

  if (!authenticated) {
    return (
      <section className="panel">
        <h1 className="claim-title">{t.claimH}</h1>
        <p className="muted">{t.claimP}</p>
        <button className="btn btn-primary btn-wide" onClick={login}>{t.signIn}</button>
      </section>
    );
  }

  if (error) {
    return (
      <section className="panel">
        <h1 className="claim-title">{t.failH}</h1>
        <p className="muted">{error}</p>
        <button className="btn btn-ghost btn-wide" onClick={signOut}>{t.signOut}</button>
      </section>
    );
  }

  if (!result) return <section className="panel"><p className="muted">{t.checking}</p></section>;

  const sim = account?.sim ?? null;
  return (
    <section className="panel">
      <h1 className="claim-title">
        {result.delivered > 0 ? fill(t.got, { usd: usd(result.usd) }) : sim ? t.yours : t.nothing}
      </h1>
      {!sim && (
        <p className="muted">
          {result.waiting > 0
            ? t.onWay
            : fill(t.nobody, { h: result.handle })}
        </p>
      )}
      {sim && (
        <>
          {typeof account?.balanceUsd === "number" && <p className="muted">{fill(t.balance, { usd: usd(account.balanceUsd) })}</p>}
          {sim.installUrl && <a className="btn btn-primary btn-wide" href={sim.installUrl}>{t.install}</a>}
          {sim.qr && (
            <details className="claim-qr">
              <summary>{t.qr}</summary>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={sim.qr} alt="eSIM install code" width={220} height={220} />
            </details>
          )}
          <div className="callout">
            <strong>{t.roamH}</strong>
            <p>{t.roamP}</p>
          </div>
          {result.waiting > 0 && <p className="muted">{t.stillAdding}</p>}
        </>
      )}
      {result.linked ? (
        <div className="claim-link">
          <p className="muted">{fill(t.linked, { w: short(result.wallet) })}</p>
          <Link className="btn btn-primary btn-wide" href="/app">{t.openAccount}</Link>
        </div>
      ) : sim ? (
        <div className="claim-link">
          <strong>{t.wantTopUp}</strong>
          <p className="muted">{t.linkP}</p>
          <button className="btn btn-ghost btn-wide" onClick={link} disabled={linking}>{linking ? t.checkWallet : t.linkBtn}</button>
          {linkNote && <p className="hint" role="status">{linkNote}</p>}
        </div>
      ) : null}
      <p className="muted claim-who">{fill(t.signedAs, { h: result.handle })}</p>
      <button className="btn btn-ghost btn-wide" onClick={signOut}>{t.signOut}</button>
    </section>
  );
}
