"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  createPublicClient, createWalletClient, custom, defineChain, formatUnits, isAddress, parseUnits,
  type Address, type EIP1193Provider, type Hex,
} from "viem";
import { erc20Abi, vadoPayAbi } from "../../lib/abi.ts";
import { CENTROIDS } from "../../lib/centroids.ts";
import { COUNTRY_CODES, countryName } from "../../lib/countries.ts";
import type { PublicQuote } from "../../lib/quote.ts";
import { signInMessage } from "../../lib/signin.ts";
import { Globe } from "../components/Globe.tsx";
import { SimMark } from "../components/SimMark.tsx";

interface Activity {
  id: string;
  type: "esim" | "topup" | "refill" | "gift_in" | "gift_out";
  usd: number;
  feeUsd: number;
  other?: string;
  txHash: string;
  at: string;
}
interface Status {
  ready: boolean;
  country: string | null;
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
  activity?: Activity[];
}
type Step = "idle" | "approve" | "pay" | "deliver" | "done";

const usd = (n: number) => `$${n.toFixed(2)}`;
const short = (a: string) => `${a.slice(0, 6)}…${a.slice(-4)}`;
const PACKS = [5, 10, 20, 50];
// rough daily data use, for planning a trip
const USE = { light: { label: "Light", gb: 0.3, hint: "maps and messages" }, regular: { label: "Regular", gb: 1, hint: "social and browsing" }, heavy: { label: "Heavy", gb: 3, hint: "video and hotspot" } } as const;
type UseKey = keyof typeof USE;
const gbText = (n: number) => (n >= 10 ? n.toFixed(0) : n.toFixed(1));
const ACTIVITY_LABEL: Record<Activity["type"], string> = {
  esim: "Bought your eSIM",
  topup: "Topped up",
  refill: "Auto-refill",
  gift_in: "Data received",
  gift_out: "Data sent",
};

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
  const [country, setCountry] = useState("");
  const [quote, setQuote] = useState<PublicQuote | null>(null);
  const [quoteNote, setQuoteNote] = useState<string | null>(null);
  const [days, setDays] = useState(7);
  const [use, setUse] = useState<UseKey>("regular");

  useEffect(() => {
    setHasWallet(provider() !== null);
    fetch("/api/status")
      .then((r) => r.json())
      .then((st: Status) => {
        setStatus(st);
        if (st.country) setCountry(st.country);
      })
      .catch(() => setNote("Couldn't reach Vado. Check your connection and reload."));
  }, []);

  // prices for the chosen country
  useEffect(() => {
    if (!country) return;
    let live = true;
    setQuote(null);
    setQuoteNote(null);
    fetch(`/api/rates?country=${country}`)
      .then(async (r) => {
        if (!live) return;
        if (r.ok) setQuote((await r.json()) as PublicQuote);
        else setQuoteNote(r.status === 404 ? `No coverage in ${countryName(country)} yet.` : "Prices didn't load. Try again in a moment.");
      })
      .catch(() => live && setQuoteNote("Prices didn't load. Check your connection."));
    return () => {
      live = false;
    };
  }, [country]);

  const countries = useMemo(
    () => COUNTRY_CODES.map((c) => ({ code: c, name: countryName(c) })).sort((a, b) => a.name.localeCompare(b.name)),
    [],
  );

  async function signOut() {
    await fetch("/api/session", { method: "DELETE" }).catch(() => {});
    setSignedIn(false);
    setAccount(null);
    setWallet(null);
    setUsdg(null);
    setStep("idle");
    setNote(null);
  }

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

  const walletUsdg = usdg === null ? null : Number(formatUnits(usdg, 6));
  const stage = !wallet ? "connect" : !signedIn ? "signin" : "in";
  const balance = hasSim ? account?.balanceUsd ?? null : null;
  const cheapest = quote?.cheapest ?? null;
  const dearest = quote && quote.networks.length > 0 ? quote.networks[quote.networks.length - 1]! : null;
  const spread = Boolean(cheapest && dearest && dearest.perGbUsd > cheapest.perGbUsd);
  const payDollars = Number(formatUnits(amountUnits, 6));
  const gbFor = (dollars: number) => (cheapest && cheapest.perGbUsd > 0 ? dollars / cheapest.perGbUsd : 0);
  const place = country ? countryName(country) : "";
  const focus = country ? CENTROIDS[country] ?? null : null;

  const tripGb = days * USE[use].gb;
  const tripDollars = cheapest ? Math.max(2, Math.ceil(tripGb * cheapest.perGbUsd)) : 0;
  const sliderValue = Math.min(100, Math.max(2, Math.round(payDollars) || 2));

  const stepText: Record<Step, string> = {
    idle: "", done: "",
    approve: "Approve USDG in your wallet.",
    pay: "Confirm the payment in your wallet.",
    deliver: "Payment received. Setting up your data.",
  };
  const stepIndex = { idle: -1, approve: 0, pay: 1, deliver: 2, done: 3 }[step];

  const bar = (
    <header className="appbar">
      <a className="appbar-logo" href="/" aria-label="Vado home"><SimMark size={32} /></a>
      {wallet && (
        <div className="appbar-right">
          <span className="chip">{short(wallet)}</span>
          {signedIn && <button className="linkbtn" onClick={signOut}>Sign out</button>}
        </div>
      )}
    </header>
  );

  // The globe: pick a place, it turns to face it and shows what data costs there.
  const world = (
    <section className="stage" aria-label="Prices by country">
      <Globe mode="stage" focus={focus} />
      <div className="stage-top">
        <h1 className="stage-title">
          Data in{" "}
          <span className="stage-pick">
            <select aria-label="Country" value={country} onChange={(e) => setCountry(e.target.value)}>
              <option value="" disabled>a country</option>
              {countries.map((c) => (
                <option key={c.code} value={c.code}>{c.name}</option>
              ))}
            </select>
          </span>
        </h1>
      </div>
      <div className="stage-bottom">
        {!country && <p className="stage-note">Choose a country and the globe will take you there.</p>}
        {country && !quote && <p className="stage-note">{quoteNote ?? `Finding prices in ${place}.`}</p>}
        {quote && cheapest && (
          <>
            <div className="stage-price">
              <p className="stage-num">
                {usd(cheapest.perGbUsd)}
                <span>per GB</span>
              </p>
              <p className="stage-sub">
                {balance !== null
                  ? `Your ${usd(balance)} is about ${gbText(gbFor(balance))} GB here.`
                  : `$10 is about ${gbText(gbFor(10))} GB here.`}
              </p>
            </div>
            <ul className="nets">
              {quote.networks.map((n) => (
                <li key={n.operator}>
                  <span className="nets-name">{n.operator}</span>
                  <span className="nets-bar" aria-hidden="true">
                    <i style={{ width: `${Math.max(8, (cheapest.perGbUsd / n.perGbUsd) * 100)}%` }} />
                  </span>
                  <span className="nets-price">{usd(n.perGbUsd)}</span>
                </li>
              ))}
            </ul>
          </>
        )}
      </div>
    </section>
  );

  const card = (
    <section className="simcard" aria-label="Your data account">
      <div className="simcard-top">
        <SimMark size={30} title="" />
        <span className={`pill${hasSim ? " is-live" : ""}`}>
          {hasSim ? "Active" : stage === "in" ? "No eSIM yet" : "Not connected"}
        </span>
      </div>
      <p className="simcard-amount">{hasSim ? (balance === null ? "…" : usd(balance)) : "$0.00"}</p>
      <div className="simcard-foot">
        <span>Data balance</span>
        {stage === "in" && (
          <span>
            {account?.usedUsd ? `${usd(account.usedUsd)} used · ` : ""}
            {walletUsdg === null ? "" : `${walletUsdg.toFixed(2)} USDG in wallet`}
          </span>
        )}
      </div>
    </section>
  );

  const start = stage !== "in" && (
    <section className="panel">
      {hasWallet === false ? (
        <>
          <h2 className="panel-title">Open Vado in your wallet</h2>
          <p className="muted">
            Buying needs a crypto wallet. On a phone, open vado.digital inside your wallet app's built-in browser.
          </p>
          <a className="btn btn-primary btn-wide" href="https://metamask.app.link/dapp/vado.digital/app">Open in MetaMask</a>
        </>
      ) : (
        <>
          <ol className="path">
            <li className={stage === "connect" ? "is-now" : "is-done"}>Connect your wallet</li>
            <li className={stage === "signin" ? "is-now" : ""}>Sign in. It's free and moves no funds</li>
            <li>Get your eSIM and load data</li>
          </ol>
          {stage === "connect" ? (
            <button className="btn btn-primary btn-wide" onClick={connect} disabled={!status || hasWallet === null}>Connect wallet</button>
          ) : (
            <button className="btn btn-primary btn-wide" onClick={signIn}>Sign in</button>
          )}
        </>
      )}
    </section>
  );

  const esim = stage === "in" && hasSim && (
    <section className="panel">
      <h2 className="panel-title">Your eSIM</h2>
      <div className="row">
        {account?.sim?.installUrl && <a className="btn btn-primary" href={account.sim.installUrl}>Install on this iPhone</a>}
        {account?.sim?.qr && (
          <button className="btn btn-ghost" onClick={() => setShowQr((v) => !v)}>{showQr ? "Hide QR code" : "Show QR code"}</button>
        )}
      </div>
      {showQr && account?.sim?.qr && (
        // eslint-disable-next-line @next/next/no-img-element
        <img className="qr" src={account.sim.qr} alt="QR code to install your Vado eSIM" />
      )}
      <ol className="setup">
        <li>Install it, and name the line Vado when your phone asks.</li>
        <li>Turn on Data Roaming for the Vado line.</li>
        <li>
          {spread && cheapest
            ? `In ${place}, choose ${cheapest.operator} in network settings. It costs the least.`
            : "Set the Vado line as your mobile data line when you travel."}
        </li>
      </ol>
    </section>
  );

  const load = stage === "in" && (
    <section className="panel">
      <div className="tabs" role="tablist">
        <button role="tab" aria-selected={mode === "self"} className={mode === "self" ? "is-on" : ""} onClick={() => setMode("self")}>
          {hasSim ? "Top up" : "Get eSIM"}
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

      <div className="amount">
        <label className="amount-big">
          <span>$</span>
          <input
            inputMode="decimal" aria-label="Amount in dollars" value={amount}
            style={{ width: `${Math.max(1, amount.length) + 0.4}ch` }}
            onChange={(e) => setAmount(e.target.value.replace(/[^0-9.]/g, "").slice(0, 6))}
          />
        </label>
        <p className="amount-gb">
          {cheapest && payDollars > 0
            ? `about ${gbText(gbFor(payDollars))} GB in ${place}`
            : account && account.heldUsd > 0 && !hasSim
              ? `plus ${usd(account.heldUsd)} waiting from a gift`
              : "of data balance"}
        </p>
      </div>
      <input
        className="slider" type="range" min={2} max={100} step={1} value={sliderValue} aria-label="Amount"
        style={{ ["--fill" as string]: `${((sliderValue - 2) / 98) * 100}%` }}
        onChange={(e) => setAmount(e.target.value)}
      />
      <div className="presets" role="group" aria-label="Quick amounts">
        {PACKS.map((p) => (
          <button key={p} className={amount === String(p) ? "is-on" : ""} aria-pressed={amount === String(p)} onClick={() => setAmount(String(p))}>
            ${p}
          </button>
        ))}
      </div>

      <details className="planner">
        <summary>Not sure how much? Plan it by trip</summary>
        <div className="planner-row">
          <div className="stepper" role="group" aria-label="Trip length in days">
            <button onClick={() => setDays((d) => Math.max(1, d - 1))} aria-label="One day less">−</button>
            <span>{days} {days === 1 ? "day" : "days"}</span>
            <button onClick={() => setDays((d) => Math.min(90, d + 1))} aria-label="One day more">+</button>
          </div>
          <div className="seg" role="group" aria-label="How much you use">
            {(Object.keys(USE) as UseKey[]).map((k) => (
              <button key={k} className={use === k ? "is-on" : ""} aria-pressed={use === k} onClick={() => setUse(k)}>
                {USE[k].label}
              </button>
            ))}
          </div>
        </div>
        {cheapest ? (
          <div className="planner-out">
            <p>
              {USE[use].label} use, like {USE[use].hint}, is roughly {gbText(tripGb)} GB over {days} {days === 1 ? "day" : "days"}.
              In {place} that's about {usd(tripDollars)}.
            </p>
            <button className="btn btn-ghost" onClick={() => setAmount(String(tripDollars))}>Use ${tripDollars}</button>
          </div>
        ) : (
          <p className="muted">Choose a country on the globe first.</p>
        )}
      </details>

      <dl className="sum">
        <div><dt>Data balance</dt><dd>{usd(payDollars)}</dd></div>
        {feeUnits > 0n && <div><dt>eSIM, one time</dt><dd>{usd(Number(formatUnits(feeUnits, 6)))}</dd></div>}
        <div className="sum-total"><dt>You pay</dt><dd>{Number(formatUnits(totalUnits, 6)).toFixed(2)} USDG</dd></div>
      </dl>

      {busy && (
        <ol className="progress" aria-label="Payment progress">
          {["Approve", "Pay", "Set up"].map((label, i) => (
            <li key={label} className={i < stepIndex ? "is-done" : i === stepIndex ? "is-now" : ""}>{label}</li>
          ))}
        </ol>
      )}

      <button className="btn btn-primary btn-wide" onClick={pay} disabled={!canPay}>
        {busy ? "Working…" : mode === "send" ? "Send data" : hasSim ? "Top up" : "Get eSIM"}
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
  );

  const list = account?.activity ?? [];
  const activity = stage === "in" && (
    <section className="panel">
      <h2 className="panel-title">Activity</h2>
      {list.length === 0 ? (
        <p className="muted">Nothing yet. Your purchases, top-ups and gifts will show up here.</p>
      ) : (
        <ul className="acts">
          {list.map((a) => (
            <li key={`${a.id}-${a.type}`}>
              <div>
                <strong>{ACTIVITY_LABEL[a.type]}{a.other ? ` · ${short(a.other)}` : ""}</strong>
                <a href={`${status?.chain.explorerUrl}/tx/${a.txHash}`} target="_blank" rel="noopener">
                  {new Date(a.at).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" })}
                </a>
              </div>
              <span className="acts-amount">
                {a.type === "gift_out" ? "−" : "+"}{usd(a.usd)}
              </span>
            </li>
          ))}
        </ul>
      )}
      <details className="recover">
        <summary>Paid but don't see it?</summary>
        <p className="muted small">Paste the transaction hash from your wallet and we'll finish setting it up.</p>
        <div className="row">
          <input value={recoverHash} onChange={(e) => setRecoverHash(e.target.value)} placeholder="0x…" spellCheck={false} autoCapitalize="off" />
          <button className="btn btn-ghost" onClick={recover} disabled={busy}>Find my payment</button>
        </div>
      </details>
    </section>
  );

  return (
    <>
      {bar}
      <main className="appmain">
        <div className="col col-world">{world}</div>
        <div className="col">
          {card}
          {note && <p className="note" role="status">{note}</p>}
          {start}
          {esim}
          {load}
          {activity}
        </div>
      </main>
    </>
  );
}
