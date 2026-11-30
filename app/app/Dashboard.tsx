"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  createPublicClient, createWalletClient, custom, defineChain, formatUnits, isAddress, parseUnits,
  type Address, type EIP1193Provider, type Hex,
} from "viem";
import { erc20Abi, vadoPayAbi } from "../../lib/abi.ts";
import { signInMessage } from "../../lib/signin.ts";

interface Status {
  ready: boolean;
  missing: string[];
  chain: { id: number; name: string; rpcUrl: string; explorerUrl: string };
  contracts: { usdg: Address; vadoPay: Address };
}
interface Account {
  wallet: string;
  sim: { installUrl: string | null; qr: string | null } | null;
  balanceUsd?: number | null;
  usedUsd?: number | null;
  heldUsd: number;
}
type Step = "idle" | "approve" | "pay" | "deliver" | "done";

const usd = (n: number) => `$${n.toFixed(2)}`;
const short = (a: string) => `${a.slice(0, 6)}…${a.slice(-4)}`;
const PACKS = [5, 10, 20];

function provider(): EIP1193Provider | null {
  if (typeof window === "undefined") return null;
  return ((window as unknown as { ethereum?: EIP1193Provider }).ethereum) ?? null;
}

function explain(e: unknown): string {
  const m = e instanceof Error ? e.message : String(e);
  if (/user rejected|denied|rejected the request/i.test(m)) return "You cancelled that in your wallet. Nothing was charged.";
  if (/insufficient funds/i.test(m)) return "Your wallet needs a little ETH on Robinhood Chain to pay the network fee.";
  return "That didn't go through. Nothing was charged unless your wallet shows a confirmed payment.";
}

export function Dashboard() {
  const [status, setStatus] = useState<Status | null>(null);
  const [hasWallet, setHasWallet] = useState<boolean | null>(null);
  const [wallet, setWallet] = useState<Address | null>(null);
  const [usdg, setUsdg] = useState<bigint | null>(null);
  const [fees, setFees] = useState<{ sim: bigint; min: bigint } | null>(null);
  const [account, setAccount] = useState<Account | null>(null);
  const [signedIn, setSignedIn] = useState(false);
  const [amount, setAmount] = useState("10");
  const [to, setTo] = useState("");
  const [cover, setCover] = useState(true);
  const [mode, setMode] = useState<"self" | "send">("self");
  const [step, setStep] = useState<Step>("idle");
  const [note, setNote] = useState<string | null>(null);
  const [showQr, setShowQr] = useState(false);
  const [recoverHash, setRecoverHash] = useState("");

  useEffect(() => {
    setHasWallet(provider() !== null);
    fetch("/api/status").then((r) => r.json()).then(setStatus).catch(() => setNote("Couldn't reach Vado. Check your connection and reload."));
  }, []);

  const chain = useMemo(
    () => status && defineChain({
      id: status.chain.id,
      name: status.chain.name,
      nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 },
      rpcUrls: { default: { http: [status.chain.rpcUrl] } },
      blockExplorers: { default: { name: "Blockscout", url: status.chain.explorerUrl } },
    }),
    [status],
  );

  const clients = useCallback(() => {
    const p = provider();
    if (!p || !chain || !wallet) return null;
    return {
      pub: createPublicClient({ chain, transport: custom(p) }),
      wal: createWalletClient({ account: wallet, chain, transport: custom(p) }),
    };
  }, [chain, wallet]);

  const refreshChain = useCallback(async () => {
    const c = clients();
    if (!c || !status || !wallet) return;
    const [bal, sim, min] = await Promise.all([
      c.pub.readContract({ address: status.contracts.usdg, abi: erc20Abi, functionName: "balanceOf", args: [wallet] }),
      c.pub.readContract({ address: status.contracts.vadoPay, abi: vadoPayAbi, functionName: "simFee" }),
      c.pub.readContract({ address: status.contracts.vadoPay, abi: vadoPayAbi, functionName: "minTopUp" }),
    ]);
    setUsdg(bal);
    setFees({ sim, min });
  }, [clients, status, wallet]);

  const refreshAccount = useCallback(async () => {
    const res = await fetch("/api/account");
    if (res.status === 401) {
      setSignedIn(false);
      setAccount(null);
      return;
    }
    if (!res.ok) {
      setNote("You're signed in, but your account didn't load. Pull to refresh in a moment.");
      return;
    }
    const a = (await res.json()) as Account;
    // a session for a different wallet is not this wallet's session
    if (wallet && a.wallet !== wallet.toLowerCase()) {
      setSignedIn(false);
      setAccount(null);
      return;
    }
    setAccount(a);
    setSignedIn(true);
  }, [wallet]);

  useEffect(() => {
    if (wallet) {
      void refreshChain().catch(() => setNote("Couldn't read your balance. Make sure your wallet is on Robinhood Chain."));
      void refreshAccount();
    }
  }, [wallet, refreshChain, refreshAccount]);

  async function connect() {
    const p = provider();
    if (!p || !status) return;
    setNote(null);
    try {
      const [addr] = (await p.request({ method: "eth_requestAccounts" })) as Address[];
      const hexId = `0x${status.chain.id.toString(16)}` as Hex;
      try {
        await p.request({ method: "wallet_switchEthereumChain", params: [{ chainId: hexId }] });
      } catch {
        await p.request({
          method: "wallet_addEthereumChain",
          params: [{
            chainId: hexId, chainName: status.chain.name, rpcUrls: [status.chain.rpcUrl],
            blockExplorerUrls: [status.chain.explorerUrl], nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 },
          }],
        });
      }
      if (addr) setWallet(addr);
    } catch (e) {
      setNote(explain(e));
    }
  }

  async function signIn() {
    const c = clients();
    if (!c || !wallet) return;
    setNote(null);
    try {
      const issuedAt = Date.now();
      const signature = await c.wal.signMessage({ message: signInMessage(wallet, issuedAt) });
      const res = await fetch("/api/session", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ wallet, issuedAt, signature }),
      });
      if (!res.ok) throw new Error(`sign-in failed ${res.status}`);
      setSignedIn(true);
      await refreshAccount();
    } catch (e) {
      const m = String(e);
      setNote(
        /user rejected|denied/i.test(m) ? "You cancelled the sign-in."
          : /503/.test(m) ? "Sign-in isn't switched on yet. The site is missing its supplier key."
          : /401/.test(m) ? "The signature didn't match this wallet. Try again."
          : "Sign-in didn't work. Try again.",
      );
    }
  }

  async function deliver(txHash: string): Promise<boolean> {
    for (let i = 0; i < 8; i++) {
      const res = await fetch("/api/fulfil", {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ txHash }),
      });
      if (res.ok) return true;
      if (res.status === 202) {
        setNote("Your payment arrived and is being checked by hand. Your money is safe. Keep this transaction hash: " + txHash);
        return false;
      }
      if (res.status === 400 || res.status === 503) break;
      await new Promise((r) => setTimeout(r, 3000));
    }
    setNote("Your payment went through but setup hasn't finished. Paste this transaction hash in the box below to finish it: " + txHash);
    return false;
  }

  const hasSim = Boolean(account?.sim);
  const amountUnits = (() => {
    try {
      return parseUnits(amount || "0", 6);
    } catch {
      return 0n;
    }
  })();
  const feeUnits = fees ? (mode === "self" ? (hasSim ? 0n : fees.sim) : cover ? fees.sim : 0n) : 0n;
  const totalUnits = amountUnits + feeUnits;
  const tooSmall = fees !== null && amountUnits < fees.min;
  const tooPoor = usdg !== null && totalUnits > usdg;
  const badTo = mode === "send" && !isAddress(to);
  const busy = step !== "idle" && step !== "done";
  const canPay = Boolean(status?.ready) && signedIn && !busy && !tooSmall && !tooPoor && !badTo && amountUnits > 0n;

  async function pay() {
    const c = clients();
    if (!c || !status || !wallet || !canPay) return;
    setNote(null);
    try {
      const allowance = await c.pub.readContract({
        address: status.contracts.usdg, abi: erc20Abi, functionName: "allowance", args: [wallet, status.contracts.vadoPay],
      });
      if (allowance < totalUnits) {
        setStep("approve");
        const h = await c.wal.writeContract({
          address: status.contracts.usdg, abi: erc20Abi, functionName: "approve", args: [status.contracts.vadoPay, totalUnits],
        });
        await c.pub.waitForTransactionReceipt({ hash: h });
      }
      setStep("pay");
      const hash = mode === "send"
        ? await c.wal.writeContract({ address: status.contracts.vadoPay, abi: vadoPayAbi, functionName: "topUpFor", args: [to as Address, amountUnits, cover] })
        : hasSim
          ? await c.wal.writeContract({ address: status.contracts.vadoPay, abi: vadoPayAbi, functionName: "topUp", args: [amountUnits] })
          : await c.wal.writeContract({ address: status.contracts.vadoPay, abi: vadoPayAbi, functionName: "buySim", args: [amountUnits] });
      const receipt = await c.pub.waitForTransactionReceipt({ hash });
      if (receipt.status !== "success") throw new Error("payment reverted");

      setStep("deliver");
      const ok = await deliver(hash);
      await Promise.all([refreshAccount(), refreshChain()]);
      setStep(ok ? "done" : "idle");
      if (ok && mode === "send") setNote(`Sent. ${short(to)} can open Vado and sign in to see it.`);
    } catch (e) {
      setStep("idle");
      setNote(explain(e));
    }
  }

  async function recover() {
    if (!/^0x[0-9a-fA-F]{64}$/.test(recoverHash.trim())) {
      setNote("That doesn't look like a transaction hash. It starts with 0x and is 66 characters long.");
      return;
    }
    setNote(null);
    setStep("deliver");
    const ok = await deliver(recoverHash.trim());
    await refreshAccount();
    setStep("idle");
    if (ok) {
      setRecoverHash("");
      setNote("Found it. Your account is up to date.");
    }
  }

  // ── screens ──

  if (hasWallet === false) {
    return (
      <section className="panel">
        <h1>Open Vado in your wallet</h1>
        <p className="muted">
          This page needs a crypto wallet. On a phone, open vado.digital inside your wallet app's built-in browser.
        </p>
        <a className="btn btn-solid" href="https://metamask.app.link/dapp/vado.digital/app">Open in MetaMask</a>
      </section>
    );
  }

  if (!wallet) {
    return (
      <section className="panel">
        <h1>Your data account</h1>
        <p className="muted">Connect a wallet on Robinhood Chain to buy an eSIM, top up or send data.</p>
        <button className="btn btn-solid" onClick={connect} disabled={!status || hasWallet === null}>Connect wallet</button>
        {note && <p className="note" role="status">{note}</p>}
      </section>
    );
  }

  const stepText: Record<Step, string> = {
    idle: "", done: "",
    approve: "Approve USDG in your wallet.",
    pay: "Confirm the payment in your wallet.",
    deliver: "Payment received. Setting up your data.",
  };

  return (
    <>
      <section className="panel">
        <p className="who">
          {short(wallet)}
          <span>{usdg === null ? "" : `${Number(formatUnits(usdg, 6)).toFixed(2)} USDG in wallet`}</span>
        </p>

        {!signedIn ? (
          <>
            <h1>Sign in to see your account</h1>
            <p className="muted">Your wallet will ask you to sign a message. It's free and moves no funds.</p>
            <button className="btn btn-solid" onClick={signIn}>Sign in</button>
          </>
        ) : hasSim ? (
          <>
            <p className="balance">
              {account?.balanceUsd == null ? "…" : usd(account.balanceUsd)}
              <span>data balance</span>
            </p>
            <div className="row">
              {account?.sim?.installUrl && <a className="btn btn-solid" href={account.sim.installUrl}>Install on this iPhone</a>}
              {account?.sim?.qr && (
                <button className="btn btn-ghost" onClick={() => setShowQr((v) => !v)}>{showQr ? "Hide QR code" : "Show QR code"}</button>
              )}
            </div>
            {showQr && account?.sim?.qr && (
              // eslint-disable-next-line @next/next/no-img-element
              <img className="qr" src={account.sim.qr} alt="QR code to install your Vado eSIM" />
            )}
            <p className="muted small">
              After installing, turn on Data Roaming for the Vado line. Balance updates a few minutes behind your usage.
            </p>
          </>
        ) : (
          <>
            <h1>Get your eSIM</h1>
            <p className="muted">
              One eSIM that works in every country we cover. Pick how much data balance to start with.
              {account && account.heldUsd > 0 ? ` You also have ${usd(account.heldUsd)} waiting from a gift.` : ""}
            </p>
          </>
        )}
      </section>

      {signedIn && (
        <section className="panel">
          <div className="tabs" role="tablist">
            <button role="tab" aria-selected={mode === "self"} className={mode === "self" ? "is-on" : ""} onClick={() => setMode("self")}>
              {hasSim ? "Top up" : "Buy eSIM"}
            </button>
            <button role="tab" aria-selected={mode === "send"} className={mode === "send" ? "is-on" : ""} onClick={() => setMode("send")}>
              Send data
            </button>
          </div>

          {mode === "send" && (
            <>
              <label className="field">
                <span>Their wallet address</span>
                <input value={to} onChange={(e) => setTo(e.target.value.trim())} placeholder="0x…" spellCheck={false} autoCapitalize="off" />
              </label>
              <label className="check">
                <input type="checkbox" checked={cover} onChange={(e) => setCover(e.target.checked)} />
                <span>Pay for their eSIM too, in case they don't have one</span>
              </label>
            </>
          )}

          <div className="packs" role="group" aria-label="Amount">
            {PACKS.map((p) => (
              <button key={p} className={`pack${amount === String(p) ? " is-on" : ""}`} aria-pressed={amount === String(p)} onClick={() => setAmount(String(p))}>
                ${p}
              </button>
            ))}
          </div>
          <label className="field">
            <span>Or another amount in dollars</span>
            <input inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value.replace(/[^0-9.]/g, ""))} />
          </label>

          <dl className="sum">
            <div><dt>Data balance</dt><dd>{usd(Number(formatUnits(amountUnits, 6)))}</dd></div>
            {feeUnits > 0n && <div><dt>eSIM, one time</dt><dd>{usd(Number(formatUnits(feeUnits, 6)))}</dd></div>}
            <div className="sum-total"><dt>You pay</dt><dd>{Number(formatUnits(totalUnits, 6)).toFixed(2)} USDG</dd></div>
          </dl>

          <button className="btn btn-solid btn-wide" onClick={pay} disabled={!canPay}>
            {busy ? "Working…" : mode === "send" ? "Send data" : hasSim ? "Top up" : "Buy eSIM"}
          </button>

          <p className="hint" role="status">
            {busy ? stepText[step]
              : !status?.ready ? `Buying isn't open yet. Still to set up: ${status?.missing.join(", ") ?? "…"}.`
              : tooSmall && fees ? `The smallest amount is ${usd(Number(formatUnits(fees.min, 6)))}.`
              : tooPoor ? "You don't have enough USDG in this wallet."
              : badTo ? "Enter the wallet address to send to."
              : step === "done" ? "Done. Your balance is updated."
              : ""}
          </p>
        </section>
      )}

      {note && <p className="note" role="status">{note}</p>}

      {signedIn && (
        <details className="recover">
          <summary>Paid but don't see it?</summary>
          <p className="muted small">Paste the transaction hash from your wallet and we'll finish setting it up.</p>
          <div className="row">
            <input value={recoverHash} onChange={(e) => setRecoverHash(e.target.value)} placeholder="0x…" spellCheck={false} autoCapitalize="off" />
            <button className="btn btn-ghost" onClick={recover} disabled={busy}>Find my payment</button>
          </div>
        </details>
      )}
    </>
  );
}
