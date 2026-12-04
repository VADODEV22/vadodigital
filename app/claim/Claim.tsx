"use client";
import { PrivyProvider, usePrivy, useWallets } from "@privy-io/react-auth";
import { useEffect, useRef, useState } from "react";
import { defineChain, toHex } from "viem";
import { MAINNET } from "../../lib/chain.ts";
import { countryName } from "../../lib/countries.ts";
import { fill, type Dict, type Lang } from "../../lib/i18n.ts";
import { linkMessage } from "../../lib/signin.ts";
import { GiftView, type Account, type Result } from "./GiftView.tsx";

const robinhood = defineChain({
  id: MAINNET.id,
  name: MAINNET.name,
  nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 },
  rpcUrls: { default: { http: [MAINNET.rpcUrl] } },
  blockExplorers: { default: { name: "Blockscout", url: MAINNET.explorerUrl } },
});

type Eth = { request(a: { method: string; params?: unknown[] }): Promise<unknown> };
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

export function Claim({ appId, t, lang, handle }: { appId: string; t: Dict; lang: Lang; handle: string | null }) {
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
      <Inner t={t} lang={lang} handle={handle} />
    </PrivyProvider>
  );
}

function Inner({ t, lang, handle }: { t: Dict; lang: Lang; handle: string | null }) {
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

  // what is waiting for this handle, and what a gigabyte costs where the visitor is
  const [pending, setPending] = useState<{ usd: number } | null>(null);
  const [place, setPlace] = useState<{ name: string; perGb: number } | null>(null);
  useEffect(() => {
    if (handle) {
      fetch(`/api/gift?handle=${handle}`).then((r) => (r.ok ? r.json() : null)).then((j: { usd?: number } | null) => setPending({ usd: j?.usd ?? 0 })).catch(() => setPending({ usd: 0 }));
    }
    Promise.all([fetch("/api/status").then((r) => r.json()), fetch("/api/rates/all").then((r) => r.json())])
      .then(([st, all]: [{ country?: string | null }, { prices?: Record<string, number> }]) => {
        const perGb = st.country ? all.prices?.[st.country] : undefined;
        if (st.country && perGb) setPlace({ name: countryName(st.country, lang), perGb });
      })
      .catch(() => {});
  }, [handle, lang]);

  return (
    <GiftView
      t={t} handle={handle} pending={pending} place={place} ready={ready}
      phase={error ? "error" : result ? "done" : authenticated ? "checking" : "idle"}
      error={error} result={result} account={account} linking={linking} linkNote={linkNote}
      onSignIn={login} onLink={link} onSignOut={signOut}
    />
  );
}
