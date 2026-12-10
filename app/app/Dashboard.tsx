"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  createPublicClient, createWalletClient, custom, defineChain, formatUnits, isAddress, parseUnits,
  type Address, type EIP1193Provider, type Hex,
} from "viem";
import { RequestLink } from "./RequestLink.tsx";
import { RoamingCard } from "./RoamingCard.tsx";
import { erc20Abi, vadoBatchAbi, vadoFamilyAbi, vadoPayAbi, vadoSavingsAbi } from "../../lib/abi.ts";
import vdToken from "../../lib/vdtoken.json" with { type: "json" };
import { COUNTRY_CODES, countryName } from "../../lib/countries.ts";
import { dataText, priceBand } from "../../lib/pricing.ts";
import type { PublicQuote } from "../../lib/quote.ts";
import { DEPLOYMENT } from "../../lib/deployment.ts";
import { quoteStock, vadoZapAbi, withSlippage, zapOrder, ZapAction, type StockQuote } from "../../lib/zap.ts";
import { signInMessage } from "../../lib/signin.ts";
import { ReachBars, UsageBars } from "../components/Charts.tsx";
import { CountryPicker } from "../components/CountryPicker.tsx";
import { WorldMap } from "../components/WorldMap.tsx";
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
  operator: Address | null;
  x?: boolean;
}
interface Account {
  wallet: string;
  sim: { installUrl: string | null; qr: string | null; last4?: string; createdAt?: string } | null;
  balanceUsd?: number | null;
  usedUsd?: number | null;
  heldUsd: number;
  activity?: Activity[];
  usage?: { d: string; usd: number }[];
  auto?: { outcome: string; at: string } | null;
  cap?: { usd: number; spentUsd: number; paused: boolean } | null;
  passport?: { c: string; at: string }[];
  stamped?: string | null;
  handle?: string | null;
}
const compact = (n: number) => (n >= 1e6 ? `${+(n / 1e6).toFixed(1)}M` : n >= 1e3 ? `${+(n / 1e3).toFixed(1)}K` : String(n));

type View = "overview" | "load" | "send" | "esim" | "activity" | "rewards" | "savings" | "family" | "help";
interface Savings {
  live: boolean; estApy: number; contract?: string; balance?: number; principal?: number; earned?: number; keep?: boolean; lastHarvest?: string | null;
}
interface FamilyMember {
  address: string; handle: string | null; amount: number; cap: number; room: number; hasSim: boolean; dataUsd: number | null;
  last: { outcome: string; at: string } | null;
}
interface Family { live: boolean; contract?: string; allowance?: number; members?: FamilyMember[] }
interface Rewards {
  code: string; link: string; vdx: number; referrals: number; maxReferrals: number; gaveUsd: number;
  tier: number; multiplier: number; vd: { live: boolean; min?: number; high?: number };
}
type Sheet = "load" | "send" | "esim";
const isSheet = (v: View): v is Sheet => v === "load" || v === "send" || v === "esim";
type Step = "idle" | "approve" | "pay" | "deliver" | "done";

const usd = (n: number) => `$${n.toFixed(2)}`;
const short = (a: string) => (a.startsWith("@") ? a : `${a.slice(0, 6)}…${a.slice(-4)}`);
// an X handle typed as @name
const asHandle = (v: string) => (/^@[A-Za-z0-9_]{1,15}$/.test(v) ? v.slice(1).toLowerCase() : null);
const PACKS = [5, 10, 20, 50];
// rough daily data use, for planning a trip
const USE = { light: { label: "Light", gb: 0.3, hint: "maps and messages" }, regular: { label: "Regular", gb: 1, hint: "social and browsing" }, heavy: { label: "Heavy", gb: 3, hint: "video and hotspot" } } as const;
type UseKey = keyof typeof USE;
// amounts under a gigabyte read in MB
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
  if (/no route/i.test(m)) return "There's no market to swap that stock to USDG right now. Pay with USDG instead.";
  if (/TooLittleUsdg|Too much requested|STF|amountInMaximum/i.test(m)) return "The price moved while you were paying. Nothing was charged. Try again.";
  if (/insufficient funds/i.test(m)) return "Your wallet needs a little ETH on Robinhood Chain to pay the network fee.";
  return "That didn't go through. Nothing was charged unless your wallet shows a confirmed payment.";
}

interface Holding { address: Address; name: string; symbol: string; decimals: number; balance: string }

function tokenText(units: bigint, decimals: number): string {
  const n = Number(formatUnits(units, decimals));
  return n >= 100 ? n.toFixed(2) : n >= 1 ? n.toFixed(3) : n.toPrecision(3);
}

export function Dashboard() {
  const [status, setStatus] = useState<Status | null>(null);
  const [hasWallet, setHasWallet] = useState<boolean | null>(null);
  const [wallet, setWallet] = useState<Address | null>(null);
  const [usdg, setUsdg] = useState<bigint | null>(null);
  const [fees, setFees] = useState<{ sim: bigint; min: bigint } | null>(null);
  const [account, setAccount] = useState<Account | null>(null);
  const [signedIn, setSignedIn] = useState(false);
  const [rewards, setRewards] = useState<Rewards | null>(null);
  const [savings, setSavings] = useState<Savings | null>(null);
  const [saveAmt, setSaveAmt] = useState("100");
  const [saveBusy, setSaveBusy] = useState<string | null>(null);
  const [saveNote, setSaveNote] = useState<string | null>(null);
  const loadSavings = useCallback(async () => {
    const r = await fetch("/api/savings", { cache: "no-store" }).catch(() => null);
    if (r?.ok) setSavings((await r.json()) as Savings);
  }, []);
  const [family, setFamily] = useState<Family | null>(null);
  const [famWho, setFamWho] = useState("");
  const [famAmt, setFamAmt] = useState("5");
  const [famCap, setFamCap] = useState("20");
  const [famBusy, setFamBusy] = useState<string | null>(null);
  const [famNote, setFamNote] = useState<string | null>(null);
  const loadFamily = useCallback(async () => {
    const r = await fetch("/api/family", { cache: "no-store" }).catch(() => null);
    if (r?.ok) setFamily((await r.json()) as Family);
  }, []);
  const [alertsOn, setAlertsOn] = useState<boolean | null>(null);
  const [alertBusy, setAlertBusy] = useState(false);
  const [alertNote, setAlertNote] = useState<string | null>(null);
  // iPhone Safari outside the home screen can't take notifications yet
  const [iosBrowser, setIosBrowser] = useState(false);
  useEffect(() => {
    const nav = navigator as Navigator & { standalone?: boolean };
    setIosBrowser(/iPhone|iPad|iPod/.test(navigator.userAgent) && !nav.standalone);
  }, []);
  const [copied, setCopied] = useState(false);
  const [amount, setAmount] = useState("10");
  const [toRaw, setTo] = useState("");
  const to = toRaw.trim();
  const [giftNote, setGiftNote] = useState("");
  // send by link: a claim link instead of a handle or address
  const [byLink, setByLink] = useState(false);
  const [dropOn, setDropOn] = useState(false);
  const [dropN, setDropN] = useState("10");
  const [myDrops, setMyDrops] = useState<{ code: string; url: string; n: number; share: number; claimed: number; funded: boolean; closed: boolean; leftover: number; at: string }[] | null>(null);
  const [dropBusy, setDropBusy] = useState<string | null>(null);
  const loadDrops = useCallback(async () => {
    const r = await fetch("/api/drop", { cache: "no-store" }).catch(() => null);
    if (r?.ok) setMyDrops(((await r.json()) as { drops: NonNullable<typeof myDrops> }).drops);
  }, []);
  async function takeBack(code: string) {
    setDropBusy(code);
    const r = await fetch("/api/drop", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "return", code }) }).catch(() => null);
    const j = (await r?.json().catch(() => null)) as { usd?: number; error?: string } | null;
    setDropBusy(null);
    setNote(r?.ok ? `${usd(j?.usd ?? 0)} is back on your eSIM as data.` : j?.error === "no_sim" ? "Get your own eSIM first, then the leftover can go onto it." : "That didn't work. Try again in a minute.");
    loadDrops();
  }
  const [sentLink, setSentLink] = useState<string | null>(null);
  // timed gifts: when the gift can be opened
  const [timed, setTimed] = useState(false);
  const [giftAt, setGiftAt] = useState("");
  const [cover, setCover] = useState(true);
  const [mode, setMode] = useState<"self" | "send">("self");
  const [step, setStep] = useState<Step>("idle");
  const [note, setNote] = useState<string | null>(null);
  const [showQr, setShowQr] = useState(false);
  const [recoverHash, setRecoverHash] = useState("");
  const [country, setCountry] = useState("");
  const [quote, setQuote] = useState<PublicQuote | null>(null);
  const [quoteNote, setQuoteNote] = useState<string | null>(null);
  const [view, setView] = useState<View>("overview");
  const [sheet, setSheet] = useState<Sheet | null>(null);
  const [dark, setDark] = useState(false);
  const closeBtn = useRef<HTMLButtonElement>(null);

  // remember the colour theme on this device
  useEffect(() => {
    try { if (localStorage.getItem("vado-theme") === "dark") setDark(true); } catch { /* storage can be blocked */ }
  }, []);
  useEffect(() => {
    document.body.dataset.theme = dark ? "dark" : "light";
    return () => { delete document.body.dataset.theme; };
  }, [dark]);
  const toggleDark = () => setDark((d) => {
    try { localStorage.setItem("vado-theme", d ? "light" : "dark"); } catch { /* fine */ }
    return !d;
  });

  // a sheet is open: lock the page behind it, close on Escape
  useEffect(() => {
    if (!sheet) return;
    document.body.style.overflow = "hidden";
    closeBtn.current?.focus({ preventScroll: true });
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") setSheet(null); };
    window.addEventListener("keydown", key);
    return () => { document.body.style.overflow = ""; window.removeEventListener("keydown", key); };
  }, [sheet]);
  const [prices, setPrices] = useState<Record<string, number>>({});
  const [days, setDays] = useState(7);
  const [use, setUse] = useState<UseKey>("regular");
  const [rule, setRule] = useState<{ amount: bigint; cap: bigint } | null>(null);
  const [roles, setRoles] = useState<{ operator: Address; owner: Address } | null>(null);
  const [autoAmt, setAutoAmt] = useState(5);
  const [autoCap, setAutoCap] = useState(20);
  const [autoBusy, setAutoBusy] = useState(false);
  const [autoNote, setAutoNote] = useState<string | null>(null);
  const [payWith, setPayWith] = useState<"usdg" | "stock">("usdg");
  const [holdings, setHoldings] = useState<Holding[] | null>(null);
  const [stockAddr, setStockAddr] = useState<string>("");
  const [stockQuote, setStockQuote] = useState<StockQuote | null>(null);
  const [quoteState, setQuoteState] = useState<"idle" | "loading" | "ok" | "none">("idle");

  useEffect(() => { if (signedIn) loadSavings(); else setSavings(null); }, [signedIn, loadSavings]);
  useEffect(() => { if (signedIn) loadFamily(); else setFamily(null); }, [signedIn, loadFamily]);
  useEffect(() => { if (signedIn && dropOn) loadDrops(); }, [signedIn, dropOn, loadDrops]);

  // family plan: add someone, change nothing else; or take them off
  async function familyAction(kind: "add" | "remove" | "allow", member?: string) {
    const c = clients();
    if (!c || !wallet || !status || !family?.contract) return;
    const addr = family.contract as `0x${string}`;
    setFamNote(null);
    setFamBusy(kind === "remove" ? `remove:${member}` : kind);
    try {
      const caps = (family.members ?? []).reduce((t, m) => t + m.cap, 0);
      const allowFor = async (dollars: number) => {
        const units = BigInt(Math.round(dollars * 1e6));
        const now = await c.pub.readContract({ address: status.contracts.usdg, abi: erc20Abi, functionName: "allowance", args: [wallet, addr] });
        if (now >= units) return;
        const h = await c.wal.writeContract({ address: status.contracts.usdg, abi: erc20Abi, functionName: "approve", args: [addr, units] });
        await c.pub.waitForTransactionReceipt({ hash: h });
      };
      if (kind === "add") {
        const amount = Number(famAmt), cap = Number(famCap);
        if (!(amount > 0) || !(cap >= amount)) { setFamNote("The monthly limit has to be at least one top-up."); return; }
        const f = await fetch(`/api/family?find=${encodeURIComponent(famWho.trim())}`).then(async (r) => ({ ok: r.ok, body: await r.json() })).catch(() => null);
        if (!f?.ok) {
          setFamNote(f?.body?.error === "not_on_vado" ? `@${f.body.handle} isn't on Vado yet. Send them data first, and add them once they've claimed it.` : "Type an @handle or a wallet address.");
          return;
        }
        const who = f.body.wallet as `0x${string}`;
        if (who.toLowerCase() === wallet.toLowerCase()) { setFamNote("You're already the one paying. Add someone else."); return; }
        const h = await c.wal.writeContract({ address: addr, abi: vadoFamilyAbi, functionName: "setMember", args: [who, BigInt(Math.round(amount * 1e6)), BigInt(Math.round(cap * 1e6))] });
        const rc = await c.pub.waitForTransactionReceipt({ hash: h });
        if (rc.status !== "success") throw new Error("reverted");
        await allowFor(caps + cap);
        await fetch("/api/family", { method: "POST" }).catch(() => {});
        setFamWho("");
        setFamNote(`${f.body.handle ? `@${f.body.handle}` : short(who)} is on your plan. When they run low, we'll top them up ${usd(amount)} at a time.`);
      } else if (kind === "allow") {
        await allowFor(caps);
        setFamNote("Done. Your plan can cover everyone's monthly limit now.");
      } else if (member) {
        const h = await c.wal.writeContract({ address: addr, abi: vadoFamilyAbi, functionName: "removeMember", args: [member as `0x${string}`] });
        const rc = await c.pub.waitForTransactionReceipt({ hash: h });
        if (rc.status !== "success") throw new Error("reverted");
        setFamNote("Taken off your plan.");
      }
      await loadFamily();
    } catch (e) {
      setFamNote(/rejected|denied/i.test(String(e)) ? "Cancelled in your wallet." : "That didn't go through. Nothing was taken.");
    } finally {
      setFamBusy(null);
    }
  }

  // put money into savings, take it out, or choose to keep the interest
  async function saveAction(kind: "deposit" | "withdrawAll" | "keep" | "turnIntoData") {
    const c = clients();
    if (!c || !wallet || !status || !savings?.contract) return;
    const addr = savings.contract as `0x${string}`;
    setSaveNote(null);
    setSaveBusy(kind);
    try {
      if (kind === "deposit") {
        const units = BigInt(Math.round(Number(saveAmt) * 1e6));
        if (!(units > 0n)) throw new Error("amount");
        const allowance = await c.pub.readContract({ address: status.contracts.usdg, abi: erc20Abi, functionName: "allowance", args: [wallet, addr] });
        if (allowance < units) {
          const h = await c.wal.writeContract({ address: status.contracts.usdg, abi: erc20Abi, functionName: "approve", args: [addr, units] });
          await c.pub.waitForTransactionReceipt({ hash: h });
        }
        const h = await c.wal.writeContract({ address: addr, abi: vadoSavingsAbi, functionName: "deposit", args: [units] });
        const rc = await c.pub.waitForTransactionReceipt({ hash: h });
        if (rc.status !== "success") throw new Error("reverted");
        await fetch("/api/savings", { method: "POST" }).catch(() => {});
        setSaveNote(`Saved ${usd(Number(saveAmt))}. The interest will turn into data on your eSIM.`);
      } else {
        const h = kind === "withdrawAll"
          ? await c.wal.writeContract({ address: addr, abi: vadoSavingsAbi, functionName: "withdrawAll", args: [wallet] })
          : await c.wal.writeContract({ address: addr, abi: vadoSavingsAbi, functionName: "setKeepInterest", args: [kind === "keep"] });
        const rc = await c.pub.waitForTransactionReceipt({ hash: h });
        if (rc.status !== "success") throw new Error("reverted");
        setSaveNote(kind === "withdrawAll" ? "Your savings are back in your wallet." : kind === "keep" ? "Your interest will stay in savings." : "Your interest will turn into data again.");
      }
      await Promise.all([loadSavings(), refreshChain()]);
    } catch (e) {
      setSaveNote(/rejected|denied/i.test(String(e)) ? "Cancelled in your wallet." : kind === "withdrawAll" ? "Couldn't withdraw right now. The vault may be short of cash for a moment. Try again soon." : "That didn't go through. Nothing was taken.");
    } finally {
      setSaveBusy(null);
    }
  }

  // low balance alerts: is this device subscribed?
  useEffect(() => {
    if (!signedIn || !("serviceWorker" in navigator) || !("PushManager" in window)) { setAlertsOn(null); return; }
    (async () => {
      const reg = await navigator.serviceWorker.getRegistration("/sw.js").catch(() => undefined);
      const sub = await reg?.pushManager.getSubscription().catch(() => null);
      const r = await fetch("/api/alerts").then((x) => (x.ok ? x.json() : null)).catch(() => null) as { devices?: string[] } | null;
      setAlertsOn(Boolean(sub && r?.devices?.includes(sub.endpoint)));
    })();
  }, [signedIn]);

  async function toggleAlerts() {
    setAlertNote(null);
    setAlertBusy(true);
    try {
      const reg = await navigator.serviceWorker.register("/sw.js");
      await navigator.serviceWorker.ready;
      if (alertsOn) {
        const sub = await reg.pushManager.getSubscription();
        await fetch("/api/alerts", { method: "DELETE", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ endpoint: sub?.endpoint }) });
        await sub?.unsubscribe().catch(() => {});
        setAlertsOn(false);
        return;
      }
      if ((await Notification.requestPermission()) !== "granted") {
        setAlertNote("Notifications are blocked for this site. Allow them in your browser settings, then try again.");
        return;
      }
      const { publicKey } = (await fetch("/api/alerts").then((x) => x.json())) as { publicKey: string };
      const raw = atob(publicKey.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((publicKey.length + 3) % 4));
      const key = Uint8Array.from(raw, (ch) => ch.charCodeAt(0));
      const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
      const res = await fetch("/api/alerts", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ sub: sub.toJSON() }) });
      if (!res.ok) throw new Error("save failed");
      setAlertsOn(true);
      setAlertNote("Alerts are on for this device. We'll tell you when your balance drops under $1.");
    } catch {
      setAlertNote("Couldn't turn on alerts on this device. Try again in a moment.");
    } finally {
      setAlertBusy(false);
    }
  }

  // a new passport stamp from this visit
  useEffect(() => {
    if (account?.stamped) setNote(`New passport stamp: ${countryName(account.stamped)}. See it in Rewards.`);
  }, [account?.stamped]);

  // vado.digital/app?send=@name opens Send with their handle filled in
  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    const to = q.get("send");
    const isWallet = Boolean(to && /^0x[0-9a-fA-F]{40}$/.test(to));
    if (to && (isWallet || /^@?[A-Za-z0-9_]{1,15}$/.test(to))) {
      setTo(isWallet || to.startsWith("@") ? to : `@${to}`);
      setMode("send");
      setSheet("send");
      // from a "top me up" link: the amount and note they asked for
      const amt = q.get("amt");
      if (amt && /^\d{1,4}(\.\d{1,2})?$/.test(amt)) setAmount(amt);
      const msg = q.get("note");
      if (msg) setGiftNote(msg.slice(0, 120));
    }
  }, []);

  // signed in: pass on who invited this wallet (saved from an invite link), then load points
  useEffect(() => {
    if (!signedIn) { setRewards(null); return; }
    let live = true;
    (async () => {
      let ref: string | null = null;
      try { ref = localStorage.getItem("vado-ref"); } catch { /* storage blocked */ }
      if (ref) {
        const r = await fetch("/api/referral", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ code: ref }) }).catch(() => null);
        if (r && r.status !== 401 && r.status !== 503) { try { localStorage.removeItem("vado-ref"); } catch { /* fine */ } }
      }
      const res = await fetch("/api/rewards").catch(() => null);
      if (live && res?.ok) setRewards((await res.json()) as Rewards);
    })();
    return () => { live = false; };
  }, [signedIn, account?.activity?.length]);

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

  // every country's cheapest price, for the map
  useEffect(() => {
    fetch("/api/rates/all")
      .then((r) => (r.ok ? r.json() : null))
      .then((b: { prices?: Record<string, number> } | null) => b?.prices && setPrices(b.prices))
      .catch(() => {});
  }, []);

  function go(v: View) {
    setStep((st) => (st === "done" ? "idle" : st));
    if (isSheet(v)) {
      // these open over whatever page you're on
      if (v === "send") setMode("send");
      if (v === "load") setMode("self");
      setSheet(v);
      return;
    }
    setSheet(null);
    setView(v);
    window.scrollTo({ top: 0 });
  }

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
    const pay = { address: status.contracts.vadoPay, abi: vadoPayAbi } as const;
    const [r, operator, owner] = await Promise.all([
      c.pub.readContract({ ...pay, functionName: "autoRefill", args: [wallet] }),
      c.pub.readContract({ ...pay, functionName: "operator" }),
      c.pub.readContract({ ...pay, functionName: "owner" }),
    ]);
    setRule({ amount: r[0], cap: r[1] });
    setRoles({ operator, owner });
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
  const viaStock = payWith === "stock";
  // the stock route can't add someone else's eSIM fee, so that stays a USDG-only option
  // sending to an X handle always pays for their eSIM, since they are probably new
  const linkSend = mode === "send" && Boolean(status?.x) && byLink;
  // a drop: one payment, one link, split between the first N people to open it
  const drop = linkSend && dropOn;
  const dropPeople = Math.floor(Number(dropN));
  const badDrop = drop && !(dropPeople >= 2 && dropPeople <= 100);
  const toHandle = mode === "send" && status?.x && !byLink ? asHandle(to) : null;
  // several handles at once: a bulk send, the same amount to each
  const tokens = to.split(/[\s,]+/).filter(Boolean);
  const manyTyped = mode === "send" && Boolean(status?.x) && !byLink && tokens.length > 1;
  const badTokens = manyTyped ? tokens.filter((x) => !asHandle(x)) : [];
  const maxMany = DEPLOYMENT.vadoBatch ? 50 : 10;
  const many = manyTyped && badTokens.length === 0 ? [...new Set(tokens.map((x) => asHandle(x)!))] : null;
  const tooMany = Boolean(many && many.length > maxMany);
  const people = BigInt(many ? many.length : drop && !badDrop ? dropPeople : 1);
  const coverFee = drop ? false : toHandle || many || linkSend ? true : cover;
  const feeUnits = fees ? (mode === "self" ? (hasSim ? 0n : fees.sim) : coverFee && !viaStock ? fees.sim : 0n) : 0n;
  const totalUnits = (amountUnits + feeUnits) * people;
  const tooSmall = fees !== null && amountUnits < (drop ? fees.min + fees.sim : fees.min);
  const stock = viaStock ? holdings?.find((h) => h.address === stockAddr) ?? null : null;
  const stockMax = stockQuote ? withSlippage(stockQuote.amountIn) : null;
  const tooPoor = viaStock
    ? Boolean(stock && stockMax !== null && stockMax > BigInt(stock.balance))
    : usdg !== null && totalUnits > usdg;
  const giftIso = timed && giftAt ? new Date(giftAt).toISOString() : "";
  const badTime = timed && (!giftAt || new Date(giftAt).getTime() < Date.now() + 5 * 60_000);
  const badTo = mode === "send" && !linkSend && !isAddress(to) && !toHandle && !(many && !tooMany);
  const handleNeedsUsdg = Boolean((toHandle || many || linkSend) && viaStock);
  const busy = step !== "idle" && step !== "done";
  const canPay = Boolean(status?.ready) && signedIn && !busy && !tooSmall && !tooPoor && !badTo && !badTime && !badDrop && !(drop && timed) && !handleNeedsUsdg && amountUnits > 0n
    && (!viaStock || (stock !== null && stockQuote !== null));

  // stock tokens in this wallet, looked up when they choose to pay that way
  useEffect(() => {
    if (!viaStock || !wallet) return;
    let off = false;
    setHoldings(null);
    fetch(`/api/holdings?wallet=${wallet}`)
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error("holdings"))))
      .then((j: { tokens: Holding[] }) => {
        if (off) return;
        setHoldings(j.tokens);
        setStockAddr((cur) => (j.tokens.some((t) => t.address === cur) ? cur : j.tokens[0]?.address ?? ""));
      })
      .catch(() => { if (!off) setHoldings([]); });
    return () => { off = true; };
  }, [viaStock, wallet]);

  // how much of the stock the payment would take, at today's pool price
  const stockAddress = stock?.address;
  const usdgAddress = status?.contracts.usdg;
  useEffect(() => {
    setStockQuote(null);
    setQuoteState("idle");
    const c = clients();
    if (!stockAddress || !usdgAddress || !c || totalUnits === 0n) return;
    let off = false;
    setQuoteState("loading");
    const t = setTimeout(() => {
      quoteStock(c.pub, stockAddress, usdgAddress, totalUnits)
        .then((q) => { if (!off) { setStockQuote(q); setQuoteState(q ? "ok" : "none"); } })
        .catch(() => { if (!off) setQuoteState("none"); });
    }, 500);
    return () => { off = true; clearTimeout(t); };
  }, [stockAddress, usdgAddress, totalUnits, clients]);

  async function pay() {
    const c = clients();
    if (!c || !status || !wallet || !canPay) return;
    setNote(null);
    const firstSim = mode === "self" && !hasSim;
    // keep room for auto top-ups when re-approving, so a manual payment doesn't use it up
    const reserve = rule && rule.amount > 0n ? rule.cap : 0n;
    try {
      let hash: `0x${string}`;
      let dest = to as Address;
      let noteLost = false;
      if (toHandle) {
        // the address that stands in for this handle until they sign in with X
        const r = await fetch("/api/handle", {
          method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ handle: toHandle, note: giftNote, at: giftIso }),
        });
        const j = (await r.json().catch(() => null)) as { address?: string; noteSaved?: boolean } | null;
        if (!r.ok || !j?.address || !isAddress(j.address)) throw new Error("handle lookup failed");
        dest = j.address;
        noteLost = Boolean(giftNote.trim()) && !j.noteSaved;
      }
      let link: string | null = null;
      if (drop) {
        const r = await fetch("/api/drop", {
          method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ n: dropPeople, share: Number(formatUnits(amountUnits, 6)), note: giftNote }),
        });
        const j = (await r.json().catch(() => null)) as { address?: string; url?: string; totalUnits?: string; error?: string } | null;
        if (!r.ok || !j?.address || !isAddress(j.address) || !j.url || BigInt(j.totalUnits ?? "0") !== totalUnits) throw new Error("drop failed");
        dest = j.address;
        link = j.url;
      } else if (linkSend) {
        // a fresh claim link; its address holds the gift until someone opens it
        const r = await fetch("/api/sendlink", {
          method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ note: giftNote, at: giftIso }),
        });
        const j = (await r.json().catch(() => null)) as { address?: string; url?: string } | null;
        if (!r.ok || !j?.address || !isAddress(j.address) || !j.url) throw new Error("link failed");
        dest = j.address;
        link = j.url;
      }
      if (many) {
        // one stand-in address per handle, and the note saved for each
        const r = await fetch("/api/handle", {
          method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ handles: many, note: giftNote, at: giftIso }),
        });
        const j = (await r.json().catch(() => null)) as { people?: { handle: string; address: string }[]; noteSaved?: boolean } | null;
        if (!r.ok || !j?.people || j.people.length !== many.length || j.people.some((x) => !isAddress(x.address))) throw new Error("handle lookup failed");
        const addrs = j.people.map((x) => x.address as Address);
        const spender = DEPLOYMENT.vadoBatch ?? status.contracts.vadoPay;
        const need = DEPLOYMENT.vadoBatch ? totalUnits : totalUnits + reserve;
        const allowance = await c.pub.readContract({ address: status.contracts.usdg, abi: erc20Abi, functionName: "allowance", args: [wallet, spender] });
        if (allowance < need) {
          setStep("approve");
          const h = await c.wal.writeContract({ address: status.contracts.usdg, abi: erc20Abi, functionName: "approve", args: [spender, DEPLOYMENT.vadoBatch ? totalUnits : totalUnits + reserve * 12n] });
          await c.pub.waitForTransactionReceipt({ hash: h });
        }
        setStep("pay");
        let allOk = true;
        if (DEPLOYMENT.vadoBatch) {
          // everyone in one transaction
          const h = await c.wal.writeContract({ address: DEPLOYMENT.vadoBatch, abi: vadoBatchAbi, functionName: "sendMany", args: [addrs, amountUnits, true] });
          const receipt = await c.pub.waitForTransactionReceipt({ hash: h });
          if (receipt.status !== "success") throw new Error("payment reverted");
          setStep("deliver");
          allOk = await deliver(h);
        } else {
          // no batch helper yet: one payment per person
          for (let i = 0; i < addrs.length; i++) {
            setNote(`Sending ${i + 1} of ${addrs.length}. Confirm each one in your wallet.`);
            const h = await c.wal.writeContract({ address: status.contracts.vadoPay, abi: vadoPayAbi, functionName: "topUpFor", args: [addrs[i]!, amountUnits, true] });
            const receipt = await c.pub.waitForTransactionReceipt({ hash: h });
            if (receipt.status !== "success") throw new Error("payment reverted");
            allOk = (await deliver(h)) && allOk;
          }
        }
        await Promise.all([refreshAccount(), refreshChain()]);
        setStep(allOk ? "done" : "idle");
        if (allOk) {
          setGiftNote("");
          setNote(`Sent to ${many.length} people. Their links: ${many.map((h) => `vado.digital/to/${h}`).join(", ")}${giftNote.trim() && !j.noteSaved ? ". Your note wasn't attached because you weren't signed in." : ""}`);
        }
        return;
      }
      if (viaStock) {
        if (!stock) return;
        // price it again at the moment of paying
        const q = await quoteStock(c.pub, stock.address, status.contracts.usdg, totalUnits);
        if (!q) throw new Error("no route");
        const order = zapOrder({
          quote: q, tokenIn: stock.address, usdg: status.contracts.usdg, zap: DEPLOYMENT.vadoZap, usdgOut: totalUnits,
          action: mode === "self" && !hasSim ? ZapAction.BuySim : ZapAction.TopUp,
          recipient: mode === "send" ? dest : wallet,
        });
        const allowance = await c.pub.readContract({
          address: stock.address, abi: erc20Abi, functionName: "allowance", args: [wallet, DEPLOYMENT.vadoZap],
        });
        if (allowance < order.amountIn) {
          setStep("approve");
          const h = await c.wal.writeContract({
            address: stock.address, abi: erc20Abi, functionName: "approve", args: [DEPLOYMENT.vadoZap, order.amountIn],
          });
          await c.pub.waitForTransactionReceipt({ hash: h });
        }
        setStep("pay");
        hash = await c.wal.writeContract({ address: DEPLOYMENT.vadoZap, abi: vadoZapAbi, functionName: "zap", args: [order] });
      } else {
        const allowance = await c.pub.readContract({
          address: status.contracts.usdg, abi: erc20Abi, functionName: "allowance", args: [wallet, status.contracts.vadoPay],
        });
        if (allowance < totalUnits + reserve) {
          setStep("approve");
          const h = await c.wal.writeContract({
            address: status.contracts.usdg, abi: erc20Abi, functionName: "approve", args: [status.contracts.vadoPay, totalUnits + reserve * 12n],
          });
          await c.pub.waitForTransactionReceipt({ hash: h });
        }
        setStep("pay");
        hash = mode === "send"
          ? await c.wal.writeContract({ address: status.contracts.vadoPay, abi: vadoPayAbi, functionName: "topUpFor", args: [dest, drop ? totalUnits : amountUnits, coverFee] })
          : hasSim
            ? await c.wal.writeContract({ address: status.contracts.vadoPay, abi: vadoPayAbi, functionName: "topUp", args: [amountUnits] })
            : await c.wal.writeContract({ address: status.contracts.vadoPay, abi: vadoPayAbi, functionName: "buySim", args: [amountUnits] });
      }
      const receipt = await c.pub.waitForTransactionReceipt({ hash });
      if (receipt.status !== "success") throw new Error("payment reverted");

      setStep("deliver");
      const ok = await deliver(hash);
      await Promise.all([refreshAccount(), refreshChain()]);
      setStep(ok ? "done" : "idle");
      // a brand new eSIM: go straight to installing it
      if (ok && firstSim) setSheet("esim");
      if (ok && mode === "send") {
        setGiftNote("");
        setTimed(false);
        setGiftAt("");
        if (link) setSentLink(link);
        if (drop) loadDrops();
        setNote(drop
          ? `Your drop is live. Share the link below. The first ${dropPeople} people to sign in with X get ${usd(Number(formatUnits(amountUnits, 6)))} each.`
          : link
          ? `Sent. Share the link below with them${giftIso ? `. It opens ${new Date(giftIso).toLocaleString()}` : ""}. Whoever opens it first gets the data.`
          : toHandle
          ? `Sent. Give @${toHandle} this link: vado.digital/to/${toHandle}${noteLost ? ". Your note wasn't attached because you weren't signed in." : ""}`
          : `Sent. ${short(to)} can open Vado and sign in to see it.`);
      }
    } catch (e) {
      setStep("idle");
      setNote(explain(e));
    }
  }

  const autoReady = Boolean(status?.operator && roles && roles.operator.toLowerCase() === status.operator.toLowerCase());
  const autoOn = rule !== null && rule.amount > 0n;
  // why the last auto top-up didn't happen, if it didn't
  const autoStuck = autoOn && account?.auto
    ? account.auto.outcome === "cant_pay" ? `Auto top-up couldn't run. This wallet needs at least ${usd(Number(formatUnits(rule!.amount, 6)))} in USDG.`
      : account.auto.outcome === "limit_reached" ? `Auto top-up has reached your ${usd(Number(formatUnits(rule!.cap, 6)))} limit for these 30 days. Top up yourself or raise the limit.`
      : account.auto.outcome === "failed" ? "Auto top-up didn't go through last time. We'll try again shortly."
      : null
    : null;

  // the owner sees whether the operator wallet can pay for its transactions
  const isOwner = Boolean(roles && wallet && roles.owner.toLowerCase() === wallet.toLowerCase());
  const [opGas, setOpGas] = useState<bigint | null>(null);
  useEffect(() => {
    const c = clients();
    if (!isOwner || !status?.operator || !c) return;
    c.pub.getBalance({ address: status.operator }).then(setOpGas).catch(() => {});
  }, [isOwner, status?.operator, clients]);
  const opLow = opGas !== null && opGas < 20_000_000_000_000n;

  // daily spend cap: pauses data for the rest of the day once it's reached
  const [capBusy, setCapBusy] = useState(false);
  const [capNote, setCapNote] = useState<string | null>(null);
  async function changeCap(body: { usd: number | null } | { resume: true }) {
    setCapBusy(true);
    setCapNote(null);
    try {
      const res = await fetch("/api/cap", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      if (!res.ok) setCapNote(res.status === 401 ? "Sign in again to change this." : "That didn't save. Try again in a moment.");
      await refreshAccount();
    } catch {
      setCapNote("That didn't save. Check your connection and try again.");
    } finally {
      setCapBusy(false);
    }
  }

  async function saveRule() {
    const c = clients();
    if (!c || !status || !wallet) return;
    const amount = parseUnits(String(autoAmt), 6);
    const cap = parseUnits(String(Math.max(autoCap, autoAmt)), 6);
    setAutoBusy(true);
    try {
      const allowance = await c.pub.readContract({
        address: status.contracts.usdg, abi: erc20Abi, functionName: "allowance", args: [wallet, status.contracts.vadoPay],
      });
      if (allowance < cap * 12n) {
        setAutoNote("Approve the spending limit in your wallet.");
        const h = await c.wal.writeContract({
          address: status.contracts.usdg, abi: erc20Abi, functionName: "approve", args: [status.contracts.vadoPay, cap * 12n],
        });
        await c.pub.waitForTransactionReceipt({ hash: h });
      }
      setAutoNote("Confirm the rule in your wallet.");
      const h = await c.wal.writeContract({ address: status.contracts.vadoPay, abi: vadoPayAbi, functionName: "setAutoRefill", args: [amount, cap] });
      await c.pub.waitForTransactionReceipt({ hash: h });
      await fetch("/api/autorefill", { method: "POST" }).catch(() => {});
      await Promise.all([refreshChain(), refreshAccount()]);
      setAutoNote("Auto top-up is on.");
    } catch (e) {
      setAutoNote(explain(e));
    } finally {
      setAutoBusy(false);
    }
  }

  async function cancelRule() {
    const c = clients();
    if (!c || !status) return;
    setAutoBusy(true);
    setAutoNote("Confirm in your wallet.");
    try {
      const h = await c.wal.writeContract({ address: status.contracts.vadoPay, abi: vadoPayAbi, functionName: "cancelAutoRefill" });
      await c.pub.waitForTransactionReceipt({ hash: h });
      await fetch("/api/autorefill", { method: "POST" }).catch(() => {});
      await refreshChain();
      setAutoNote("Auto top-up is off.");
    } catch (e) {
      setAutoNote(explain(e));
    } finally {
      setAutoBusy(false);
    }
  }

  // owner only: point the contract at the server's operator wallet
  async function switchOnAuto() {
    const c = clients();
    if (!c || !status?.operator) return;
    setAutoBusy(true);
    try {
      const h = await c.wal.writeContract({ address: status.contracts.vadoPay, abi: vadoPayAbi, functionName: "setOperator", args: [status.operator] });
      await c.pub.waitForTransactionReceipt({ hash: h });
      await refreshChain();
      setAutoNote("Auto top-up is now available to everyone.");
    } catch (e) {
      setAutoNote(explain(e));
    } finally {
      setAutoBusy(false);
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
  // some countries cost many times more than most; say so before money is spent there
  const band = cheapest ? priceBand(cheapest.perGbUsd) : "ok";
  const gbFor = (dollars: number) => (cheapest && cheapest.perGbUsd > 0 ? dollars / cheapest.perGbUsd : 0);
  const place = country ? countryName(country) : "";

  const tripGb = days * USE[use].gb;
  const tripDollars = cheapest ? Math.max(2, Math.ceil(tripGb * cheapest.perGbUsd)) : 0;
  const sliderValue = Math.min(100, Math.max(2, Math.round(payDollars) || 2));

  // how far a sum goes in a few well-travelled places, plus the chosen one
  const reachDollars = balance && balance > 0 ? balance : 10;
  const reach = [country, "US", "GB", "AE", "ZA", "FR", "TR", "JP", "GH", "KE"]
    .filter((c, i, all) => c && prices[c] !== undefined && all.indexOf(c) === i)
    .slice(0, 6)
    .map((c) => ({ code: c, name: countryName(c), gb: reachDollars / prices[c]!, picked: c === country }));

  const stepText: Record<Step, string> = {
    idle: "", done: "",
    approve: `Approve ${stock ? stock.symbol : "USDG"} in your wallet.`,
    pay: "Confirm the payment in your wallet.",
    deliver: "Payment received. Setting up your data.",
  };
  const stepIndex = { idle: -1, approve: 0, pay: 1, deliver: 2, done: 3 }[step];

  const NAV: { id: View; label: string; icon: string }[] = [
    { id: "overview", label: "Overview", icon: "M3 11l9-8 9 8v9a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z" },
    { id: "load", label: hasSim ? "Top up" : "Get eSIM", icon: "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zm0 5v8m-4-4h8" },
    { id: "send", label: "Send data", icon: "M21 3L10 14m11-11l-7 18-4-7-7-4z" },
    { id: "esim", label: "My eSIM", icon: "M8 3h6l5 5v10a3 3 0 0 1-3 3H8a3 3 0 0 1-3-3V6a3 3 0 0 1 3-3zm1 9h6v5H9z" },
    { id: "activity", label: "Activity", icon: "M4 6h16M4 12h16M4 18h10" },
    { id: "rewards", label: "Rewards", icon: "M12 3l2.6 5.6 6.1.7-4.5 4.2 1.2 6L12 16.6 6.6 19.5l1.2-6L3.3 9.3l6.1-.7z" },
    { id: "savings", label: "Savings", icon: "M4 10h16v9a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1zM3 6l9-3 9 3v4H3zM8 14h2M14 14h2" },
    { id: "family", label: "Family", icon: "M9 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7zM2.5 20a6.5 6.5 0 0 1 13 0M17 11a3 3 0 1 0 0-6M18 14.5a5.5 5.5 0 0 1 3.5 5.5" },
  ];
  const Icon = ({ d }: { d: string }) => (
    <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={d} />
    </svg>
  );

  const side = (
    <aside className="side">
      <a className="side-logo" href="/" aria-label="Vado home"><SimMark size={36} /></a>
      <nav className="side-nav" aria-label="Sections">
        {NAV.map((n) => (
          <button key={n.id} className={(sheet ?? view) === n.id ? "is-on" : ""} aria-current={!sheet && view === n.id ? "page" : undefined} onClick={() => go(n.id)}>
            <Icon d={n.icon} />
            <span>{n.label}</span>
          </button>
        ))}
      </nav>
      <div className="side-foot">
        <button className="side-out" onClick={() => go("help")}>Help</button>
        <button className="side-out" onClick={toggleDark}>{dark ? "Light mode" : "Dark mode"}</button>
        {signedIn && <button className="side-out" onClick={signOut}>Sign out</button>}
      </div>
    </aside>
  );

  const start = (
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
          <h2 className="panel-title">{stage === "connect" ? "Start here" : "One signature to open it"}</h2>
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

  const picker = (
    <CountryPicker countries={countries} value={country} onChange={setCountry} prices={prices} />
  );

  const networks = (
    <section className="panel detail">
      {!country && <p className="muted">Pick a country on the map to see its networks.</p>}
      {country && !quote && <p className="muted">{quoteNote ?? `Finding prices in ${place}.`}</p>}
      {quote && cheapest && (
        <>
          <div>
            <p className="detail-label">Cheapest network in {place}</p>
            <p className="detail-big">{cheapest.operator}</p>
          </div>
          <table className="nettable">
            <thead>
              <tr><th scope="col">Network</th><th scope="col">Per GB</th><th scope="col">Value</th></tr>
            </thead>
            <tbody>
              {quote.networks.map((n) => (
                <tr key={n.operator} className={n.perGbUsd === cheapest.perGbUsd ? "is-best" : ""}>
                  <th scope="row">{n.operator}</th>
                  <td>{usd(n.perGbUsd)}</td>
                  <td><span className="meter" aria-label={`${Math.round((cheapest.perGbUsd / n.perGbUsd) * 100)}% of the best value`}><i style={{ width: `${Math.max(8, (cheapest.perGbUsd / n.perGbUsd) * 100)}%` }} /></span></td>
                </tr>
              ))}
            </tbody>
          </table>
          {spread && (
            <p className="muted small">Phones join the strongest signal, not the cheapest. Choose {cheapest.operator} in your network settings.</p>
          )}
        </>
      )}
      <dl className="kv">
        <div><dt>eSIM</dt><dd>{hasSim ? `Active, ending ${account?.sim?.last4 ?? "…"}` : "None yet"}</dd></div>
        <div><dt>Wallet</dt><dd>{wallet ? short(wallet) : "Not connected"}</dd></div>
        <div><dt>In wallet</dt><dd>{walletUsdg === null ? "…" : `${walletUsdg.toFixed(2)} USDG`}</dd></div>
        <div><dt>Network</dt><dd>{status?.chain.name ?? "…"}</dd></div>
      </dl>
    </section>
  );

  const low = hasSim && balance !== null && balance <= 1.2;

  const auto = autoReady ? (
    <section className="panel">
      <div className="paywith">
        <h2 className="panel-title">Auto top-up</h2>
        <span className={`state${autoOn ? " is-on" : ""}`}>{autoOn ? "On" : "Off"}</span>
      </div>
      {autoOn && rule ? (
        <>
          <p className="muted">
            Adds {usd(Number(formatUnits(rule.amount, 6)))} from this wallet whenever your balance drops to about $1.
            Never more than {usd(Number(formatUnits(rule.cap, 6)))} in 30 days.
          </p>
          {autoStuck && <p className="hint" role="status">{autoStuck}</p>}
          <button className="btn btn-ghost" onClick={cancelRule} disabled={autoBusy}>Turn off</button>
        </>
      ) : (
        <>
          <p className="muted">
            Never run out mid-trip. When your balance drops to about $1, Vado adds more in USDG from this wallet. You set the limit, and you can turn it off any time.
          </p>
          <div className="paywith">
            <span>Add each time</span>
            <div className="seg" role="group" aria-label="Amount to add each time">
              {[5, 10, 20].map((n) => (
                <button key={n} className={autoAmt === n ? "is-on" : ""} aria-pressed={autoAmt === n} onClick={() => { setAutoAmt(n); setAutoCap((cap) => Math.max(cap, n)); }}>${n}</button>
              ))}
            </div>
          </div>
          <div className="paywith">
            <span>Most in 30 days</span>
            <div className="seg" role="group" aria-label="Most to add in 30 days">
              {[20, 50, 100].map((n) => (
                <button key={n} className={autoCap === n ? "is-on" : ""} aria-pressed={autoCap === n} onClick={() => setAutoCap(n)}>${n}</button>
              ))}
            </div>
          </div>
          <button className="btn btn-primary btn-wide" onClick={saveRule} disabled={autoBusy}>{autoBusy ? "Working…" : "Turn on auto top-up"}</button>
        </>
      )}
      {autoNote && <p className="hint" role="status">{autoNote}</p>}
      {isOwner && opLow && status?.operator && (
        <p className="hint" role="status">Only you see this: the operator wallet {short(status.operator)} is almost out of ETH, so top-ups will stop. Send it a little ETH on Robinhood Chain.</p>
      )}
    </section>
  ) : status?.operator && isOwner ? (
    <section className="panel">
      <h2 className="panel-title">Auto top-up is ready to switch on</h2>
      <p className="muted">Only you see this, as the owner. One confirmation lets the server's operator wallet run top-ups that users have agreed to. It can't move funds anywhere else.</p>
      {opLow && <p className="hint" role="status">First send a little ETH on Robinhood Chain to the operator wallet {status.operator}. It pays the small fee on each top-up.</p>}
      <button className="btn btn-primary btn-wide" onClick={switchOnAuto} disabled={autoBusy}>{autoBusy ? "Working…" : "Switch on auto top-up"}</button>
      {autoNote && <p className="hint" role="status">{autoNote}</p>}
    </section>
  ) : null;

  const overview = (
    <div className="ov">
      <div className="ov-main">
        <header className="ov-head">
          <h1 className="ov-title">Data in {picker}</h1>
          {quote && <span className="badge">{quote.networks.length} {quote.networks.length === 1 ? "network" : "networks"}</span>}
          {cheapest && <span className="ov-price">{usd(cheapest.perGbUsd)} per GB</span>}
        </header>
        <p className="muted ov-sub">Tap a country on the map to see what data costs there.</p>
        <WorldMap prices={prices} selected={country} onSelect={setCountry} tone={dark ? "night" : "light"} />
        {hasSim && <div className="ov-charts">
          <section className="panel">
            <h2 className="panel-title">Data used per day</h2>
            <UsageBars days={account?.usage ?? []} />
          </section>
          <section className="panel">
            <h2 className="panel-title">How far {usd(reachDollars)} goes</h2>
            <ReachBars items={reach} />
          </section>
        </div>}
      </div>
      <div className="ov-side">
        {band !== "ok" && cheapest && (
          <div className="warn" role="status">
            <p>
              <strong>Data in {place} is {band === "extreme" ? "very expensive" : "expensive"}.</strong>{" "}
              {usd(cheapest.perGbUsd)} per GB on the cheapest network, so $10 is only about {dataText(10 / cheapest.perGbUsd)}. Use Wi-Fi where you can.
              {hasSim && !account?.cap && <>{" "}<button className="linkish" onClick={() => go("esim")}>Set a daily cap</button></>}
            </p>
          </div>
        )}
        {account?.cap?.paused && (
          <div className="warn" role="status">
            <p>
              <strong>Data is paused.</strong> You reached today's {usd(account.cap.usd)} cap. It comes back tomorrow.{" "}
              <button className="linkish" onClick={() => changeCap({ resume: true })} disabled={capBusy}>{capBusy ? "Working…" : "Carry on today"}</button>
            </p>
          </div>
        )}
        {low && (
          <div className="warn" role="status">
            <p>
              <strong>You're almost out.</strong>{" "}
              {autoOn && autoReady ? (autoStuck ?? `Auto top-up will add ${usd(Number(formatUnits(rule!.amount, 6)))} shortly.`) : `${usd(balance ?? 0)} left${cheapest ? `, about ${dataText(gbFor(balance ?? 0))} in ${place}` : ""}.`}
            </p>
          </div>
        )}
        {hasSim && (
          <>
            <div className="tile tile-indigo">
              <span>
                Data balance
                {balance !== null && cheapest && <em>about {dataText(gbFor(balance))} in {place}</em>}
              </span>
              <strong>{balance === null ? "…" : usd(balance)}</strong>
            </div>
            <div className="tile tile-stone">
              <span>Used so far</span>
              <strong>{account?.usedUsd == null ? "$0.00" : usd(account.usedUsd)}</strong>
            </div>
            <RoamingCard days={account?.usage ?? []} />
          </>
        )}
        {stage !== "in" ? start : (
          <button className="btn btn-primary btn-wide" onClick={() => go("load")}>{hasSim ? "Top up" : "Get your eSIM"}</button>
        )}
        {networks}
      </div>
    </div>
  );

  const card = (
    <section className="simcard" aria-label="Your data account">
      <div className="simcard-top">
        <SimMark size={30} title="" />
        <span className={`pill${hasSim ? " is-live" : ""}`}>{hasSim ? "Active" : "No eSIM yet"}</span>
      </div>
      <p className="simcard-amount">{hasSim ? (balance === null ? "…" : usd(balance)) : "$0.00"}</p>
      <div className="simcard-foot">
        <span>Data balance</span>
        <span>{walletUsdg === null ? "" : `${walletUsdg.toFixed(2)} USDG in wallet`}</span>
      </div>
    </section>
  );

  const load = (
    <section className="panel">
      {mode === "send" && (
        <>
          {status?.x && (
            <div className="seg seg-wide" role="tablist" aria-label="How to send">
              <button type="button" className={!byLink ? "is-on" : ""} onClick={() => { setByLink(false); setDropOn(false); setSentLink(null); }}>To a person</button>
              <button type="button" className={byLink && !dropOn ? "is-on" : ""} onClick={() => { setByLink(true); setDropOn(false); setSentLink(null); }}>As a link</button>
              <button type="button" className={byLink && dropOn ? "is-on" : ""} onClick={() => { setByLink(true); setDropOn(true); setTimed(false); setSentLink(null); }}>Drop</button>
            </div>
          )}
          {!byLink && (
            <label className="field">
              <span>{status?.x ? "Their X handle or wallet address" : "Their wallet address"}</span>
              <input value={toRaw} onChange={(e) => setTo(e.target.value)} placeholder={status?.x ? "@handle, several @handles, or 0x…" : "0x…"} spellCheck={false} autoCapitalize="off" autoCorrect="off" />
            </label>
          )}
          {drop && (
            <label className="field">
              <span>How many people</span>
              <input inputMode="numeric" value={dropN} onChange={(e) => setDropN(e.target.value.replace(/[^0-9]/g, "").slice(0, 3))} aria-label="How many people" />
            </label>
          )}
          {drop && myDrops && myDrops.length > 0 && (
            <ul className="acts drops">
              {myDrops.slice(0, 5).map((d) => (
                <li key={d.code}>
                  <div>
                    <strong>{d.claimed} of {d.n} claimed</strong>
                    <span className="muted">{usd(d.share)} each · {!d.funded ? "waiting for payment" : d.closed ? "closed" : d.leftover > 0 ? `${usd(d.leftover)} unclaimed` : "all claimed"}</span>
                  </div>
                  {d.funded && !d.closed && d.leftover > 0 ? (
                    <button type="button" className="btn btn-ghost" disabled={dropBusy !== null} onClick={() => takeBack(d.code)}>{dropBusy === d.code ? "Working…" : "Take back"}</button>
                  ) : (
                    <button type="button" className="btn btn-ghost" onClick={() => navigator.clipboard?.writeText(d.url).catch(() => {})}>Copy link</button>
                  )}
                </li>
              ))}
            </ul>
          )}
          {(toHandle || many || linkSend) && (
            <>
              <label className="field">
                <span>Add a note (optional)</span>
                <input value={giftNote} onChange={(e) => setGiftNote(e.target.value.slice(0, 120))} placeholder="Safe travels" maxLength={120} />
              </label>
              {!drop && (
                <label className="check">
                  <input type="checkbox" checked={timed} onChange={(e) => setTimed(e.target.checked)} />
                  <span>Open on a date, like a birthday or the day they land</span>
                </label>
              )}
              {timed && (
                <label className="field">
                  <span>Opens on</span>
                  <input type="datetime-local" value={giftAt} onChange={(e) => setGiftAt(e.target.value)} />
                </label>
              )}
              {timed && giftAt && badTime && <p className="muted">Pick a time at least a few minutes from now.</p>}
            </>
          )}
          {linkSend ? (
            sentLink ? (
              <div className="sentlink">
                <div className="row">
                  <input readOnly value={sentLink} onFocus={(e) => e.currentTarget.select()} aria-label="Claim link" />
                  <button type="button" className="btn btn-ghost" onClick={() => navigator.clipboard?.writeText(sentLink).catch(() => {})}>Copy</button>
                </div>
                <div className="row">
                  {drop && <a className="btn btn-ghost" href={`https://x.com/intent/post?text=${encodeURIComponent(`Data drop: free mobile data that works in 210+ countries. First ${dropPeople} people get it.\n\n${sentLink}`)}`} target="_blank" rel="noopener">Post on X</a>}
                  <a className="btn btn-ghost" href={`https://wa.me/?text=${encodeURIComponent(`I sent you mobile data that works in 210+ countries: ${sentLink}`)}`} target="_blank" rel="noopener">WhatsApp</a>
                  <a className="btn btn-ghost" href={`https://t.me/share/url?url=${encodeURIComponent(sentLink)}&text=${encodeURIComponent("I sent you mobile data that works in 210+ countries")}`} target="_blank" rel="noopener">Telegram</a>
                </div>
              </div>
            ) : (
              <p className="muted">{viaStock ? "Sending by link needs USDG, so their eSIM is paid for too." : drop ? (badDrop ? "Pick between 2 and 100 people." : `Each of the first ${dropPeople} people to open the link gets ${usd(Number(formatUnits(amountUnits, 6)))}. Someone new spends ${fees ? usd(Number(formatUnits(fees.sim, 6))) : "$3.00"} of theirs on the eSIM, everyone else gets it all as data. One per X account. ${usd(Number(formatUnits(totalUnits, 6)))} in total, and you can take back whatever isn't claimed.`) : "You get a link to share anywhere: WhatsApp, Telegram, a DM. Whoever opens it first signs in with email or X and gets the data, eSIM included."}</p>
            )
          ) : many ? (
            <p className="muted">
              {viaStock
                ? "Sending to X handles needs USDG, so their eSIMs are paid for too."
                : tooMany
                  ? `That's ${many.length} people. The most in one go is ${maxMany}.`
                  : `${many.length} people. ${usd(Number(formatUnits(amountUnits, 6)))} of data and a ${fees ? usd(Number(formatUnits(fees.sim, 6))) : "$3.00"} eSIM each, ${usd(Number(formatUnits(totalUnits, 6)))} in total.${DEPLOYMENT.vadoBatch ? " One payment covers everyone." : ` Your wallet will ask you to confirm ${many.length} payments, one per person.`}`}
            </p>
          ) : badTokens.length > 0 ? (
            <p className="muted">To send to several people, every name needs an @ in front. Check: {badTokens.slice(0, 3).join(", ")}.</p>
          ) : toHandle ? (
            <p className="muted">
              {viaStock
                ? "Sending to an X handle needs USDG, so their eSIM is paid for too."
                : `This pays for their eSIM too. @${toHandle} gets it by signing in with X at vado.digital/to/${toHandle}. No wallet needed.`}
            </p>
          ) : viaStock ? (
            <p className="muted">Paying with a stock covers their data only. To pay for their eSIM too, pay with USDG.</p>
          ) : (
            <label className="check">
              <input type="checkbox" checked={cover} onChange={(e) => setCover(e.target.checked)} />
              <span>Pay for their eSIM too, in case they don't have one</span>
            </label>
          )}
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
            ? `about ${dataText(gbFor(payDollars) * (mode === "self" && rewards && rewards.tier > 0 ? 95 / 85 : 1))} in ${place}`
            : account && account.heldUsd > 0 && !hasSim
              ? `plus ${usd(account.heldUsd)} waiting from a gift`
              : "of data balance"}
        </p>
        {band !== "ok" && cheapest && payDollars > 0 && (
          <p className="hint" role="status">Data in {place} is {band === "extreme" ? "very expensive" : "expensive"}. This won't last long there.</p>
        )}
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
          <p className="muted">Choose a country on the Overview map first.</p>
        )}
      </details>

      <div className="paywith">
        <span>Pay with</span>
        <div className="seg" role="group" aria-label="Pay with">
          <button className={!viaStock ? "is-on" : ""} aria-pressed={!viaStock} onClick={() => setPayWith("usdg")}>USDG</button>
          <button className={viaStock ? "is-on" : ""} aria-pressed={viaStock} onClick={() => setPayWith("stock")}>Stocks</button>
        </div>
      </div>
      {viaStock && (
        holdings === null ? <p className="muted">Looking for stock tokens in your wallet…</p>
        : holdings.length === 0 ? <p className="muted">There are no stock tokens in this wallet. Pay with USDG, or move some stock tokens here first.</p>
        : (
          <div className="stocks" role="group" aria-label="Stock to pay with">
            {holdings.map((h) => (
              <button key={h.address} className={h.address === stockAddr ? "is-on" : ""} aria-pressed={h.address === stockAddr} onClick={() => setStockAddr(h.address)}>
                <strong>{h.symbol}</strong>
                <span>{tokenText(BigInt(h.balance), h.decimals)} held</span>
              </button>
            ))}
          </div>
        )
      )}

      <dl className="sum">
        <div><dt>Data balance</dt><dd>{usd(payDollars * (mode === "self" && rewards && rewards.tier > 0 ? 95 / 85 : 1))}</dd></div>
        {feeUnits > 0n && <div><dt>eSIM, one time</dt><dd>{usd(Number(formatUnits(feeUnits, 6)))}</dd></div>}
        {mode === "self" && rewards && rewards.tier > 0 && <div><dt>VD holder discount</dt><dd>10% off</dd></div>}
        {mode === "self" && rewards?.vd.live && rewards.tier === 0 && rewards.vd.min && (
          <div><dt>Hold {compact(rewards.vd.min)} $VD</dt><dd>for 10% off</dd></div>
        )}
        <div className="sum-total"><dt>You pay</dt><dd>
          {!viaStock ? `${Number(formatUnits(totalUnits, 6)).toFixed(2)} USDG`
            : stock && stockQuote ? `about ${tokenText(stockQuote.amountIn, stock.decimals)} ${stock.symbol}`
            : quoteState === "loading" ? "Getting the price…" : "…"}
        </dd></div>
      </dl>
      {viaStock && stock && stockQuote && (
        <p className="muted">
          Worth {usd(Number(formatUnits(totalUnits, 6)))}. It's swapped to USDG on Uniswap as you pay, and any {stock.symbol} it doesn't need stays in your wallet.
        </p>
      )}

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
          : viaStock && stock && quoteState === "none" ? `There's no market to swap ${stock.symbol} to USDG right now. Pick another stock or pay with USDG.`
          : tooPoor ? `You don't have enough ${stock ? stock.symbol : "USDG"} in this wallet.`
          : badTo ? (status?.x ? "Enter their X handle, like @name, or a wallet address. For several people, separate the @handles with spaces." : "Enter the wallet address to send to.")
          : step === "done" ? "Done. Your balance is updated."
          : ""}
      </p>
    </section>
  );

  const esim = hasSim ? (
    <section className="panel">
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
      <div className="callout">
        <strong>Turn on Data Roaming for this line</strong>
        <p>Your Vado eSIM connects through local networks everywhere, including at home, so it only works with Data Roaming on. It costs nothing extra. The price you see here is the full price.</p>
      </div>
      <ol className="setup">
        <li>Install it, and name the line Vado when your phone asks.</li>
        <li>In Settings, open Mobile Data, tap the Vado line and turn on Data Roaming.</li>
        <li>Set Mobile Data to the Vado line. Leave roaming off on your normal SIM.</li>
        <li>
          {spread && cheapest
            ? `In ${place}, choose ${cheapest.operator} in network settings. It costs the least.`
            : "Set the Vado line as your mobile data line when you travel."}
        </li>
      </ol>
      <div className="capbox">
        <div className="paywith">
          <h2 className="panel-title">Daily spend cap</h2>
          <span className={`state${account?.cap ? " is-on" : ""}`}>{account?.cap ? (account.cap.paused ? "Paused" : "On") : "Off"}</span>
        </div>
        <p className="muted">
          {account?.cap
            ? account.cap.paused
              ? `You've used ${usd(account.cap.spentUsd)} today, so data is paused until tomorrow.`
              : `${usd(account.cap.spentUsd)} of ${usd(account.cap.usd)} used today. Data pauses within minutes of reaching it and comes back the next day.`
            : "Pick the most you want to spend in a day. When you reach it, data pauses until tomorrow, so a busy day can't empty your balance."}
        </p>
        <div className="seg" role="group" aria-label="Daily spend cap">
          <button className={!account?.cap ? "is-on" : ""} aria-pressed={!account?.cap} disabled={capBusy} onClick={() => account?.cap && changeCap({ usd: null })}>Off</button>
          {[1, 3, 5, 10].map((n) => (
            <button key={n} className={account?.cap?.usd === n ? "is-on" : ""} aria-pressed={account?.cap?.usd === n} disabled={capBusy} onClick={() => account?.cap?.usd !== n && changeCap({ usd: n })}>${n}</button>
          ))}
        </div>
        {account?.cap?.paused && <button className="btn btn-ghost btn-wide" onClick={() => changeCap({ resume: true })} disabled={capBusy}>{capBusy ? "Working…" : "Carry on today"}</button>}
        {capNote && <p className="hint" role="status">{capNote}</p>}
      </div>
      <div className="capbox">
        <div className="paywith">
          <h2 className="panel-title">Low balance alerts</h2>
          <span className={`state${alertsOn ? " is-on" : ""}`}>{alertsOn ? "On" : "Off"}</span>
        </div>
        {alertsOn === null && iosBrowser ? (
          <p className="muted">On iPhone, add Vado to your Home Screen first: tap Share, then Add to Home Screen. Open Vado from there and turn alerts on.</p>
        ) : alertsOn === null ? (
          <p className="muted">This browser can't show notifications. Try Chrome or Safari, or add Vado to your Home Screen.</p>
        ) : (
          <>
            <p className="muted">{alertsOn ? "We'll send a notification to this device when your balance drops under $1." : "Get a notification on this device when your balance drops under $1, before your data stops."}</p>
            <button className="btn btn-ghost btn-wide" onClick={toggleAlerts} disabled={alertBusy}>{alertBusy ? "Working…" : alertsOn ? "Turn off alerts" : "Turn on alerts"}</button>
          </>
        )}
        {alertNote && <p className="hint" role="status">{alertNote}</p>}
      </div>
      <dl className="kv">
        <div><dt>Status</dt><dd>{account?.cap?.paused ? "Paused by your cap" : "Active"}</dd></div>
        <div><dt>eSIM number</dt><dd>ending {account?.sim?.last4 ?? "…"}</dd></div>
        {account?.sim?.createdAt && (
          <div><dt>Issued</dt><dd>{new Date(account.sim.createdAt).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" })}</dd></div>
        )}
      </dl>
    </section>
  ) : (
    <section className="panel">
      <p className="muted">You don't have an eSIM yet. It's a one-time {fees ? usd(Number(formatUnits(fees.sim, 6))) : "fee"}, and it works in every country we cover.</p>
      <button className="btn btn-primary btn-wide" onClick={() => go("load")}>Get your eSIM</button>
    </section>
  );

  const list = account?.activity ?? [];
  const activity = (
    <section className="panel">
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
              <span className="acts-amount">{a.type === "gift_out" ? "−" : "+"}{usd(a.usd)}</span>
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

  const saveUsd = Number(saveAmt) || 0;
  const perMonthUsd = (dollars: number) => (dollars * (savings?.estApy ?? 0.035)) / 12;
  const savingsView = !savings ? <section className="panel"><p className="muted">Loading your savings…</p></section> : (
    <>
      <section className="panel vdx">
        <div className="vdx-top">
          <div>
            <span className="vdx-num">{usd(savings.balance ?? 0)}</span>
            <span className="vdx-unit">saved</span>
          </div>
          {(savings.earned ?? 0) > 0 && <span className="vdx-boost">{usd(savings.earned ?? 0)} interest so far</span>}
        </div>
        <p className="muted">
          Your savings are lent out through the Steakhouse USDG vault on Morpho, the same one behind Robinhood Earn. The interest turns into data on your eSIM, about once it reaches {usd(Number(formatUnits(fees?.min ?? 2_000_000n, 6)))}. Your deposit stays yours, and you can take it out any time.
        </p>
        {cheapest && (savings.balance ?? 0) > 0 && (
          <p className="muted">At the recent rate of about {Math.round((savings.estApy) * 1000) / 10}% a year, that's about {usd(perMonthUsd(savings.balance ?? 0))} a month, or {dataText(gbFor(perMonthUsd(savings.balance ?? 0)))} in {place}.</p>
        )}
      </section>
      {!savings.live ? (
        <section className="panel"><h2 className="panel-h">Coming very soon</h2><p className="muted">Savings switch on as soon as the contract is live.</p></section>
      ) : (
        <section className="panel">
          <h2 className="panel-h">Add to savings</h2>
          <div className="row">
            <input inputMode="decimal" value={saveAmt} onChange={(e) => setSaveAmt(e.target.value.replace(/[^0-9.]/g, "").slice(0, 8))} aria-label="Amount to save in USDG" />
            <button className="btn btn-primary" onClick={() => saveAction("deposit")} disabled={!!saveBusy || saveUsd <= 0 || !hasSim}>{saveBusy === "deposit" ? "Saving…" : "Save"}</button>
          </div>
          <p className="muted">
            {!hasSim ? "Get your eSIM first, so the interest has somewhere to go." : cheapest && saveUsd > 0 ? `${usd(saveUsd)} saved earns about ${usd(perMonthUsd(saveUsd))} a month, about ${dataText(gbFor(perMonthUsd(saveUsd)))} in ${place}.` : "Pay in USDG from this wallet."}
          </p>
          {(savings.balance ?? 0) > 0 && (
            <div className="row">
              <button className="btn btn-ghost" onClick={() => saveAction("withdrawAll")} disabled={!!saveBusy}>{saveBusy === "withdrawAll" ? "Withdrawing…" : "Withdraw everything"}</button>
              <button className="btn btn-ghost" onClick={() => saveAction(savings.keep ? "turnIntoData" : "keep")} disabled={!!saveBusy}>{savings.keep ? "Turn interest into data" : "Keep my interest"}</button>
            </div>
          )}
          {saveNote && <p className="hint" role="status">{saveNote}</p>}
          <p className="muted">The rate changes with borrowing demand. Lending carries risk: if a market in the vault fails, savings can lose value, and withdrawals depend on the vault having cash. Only save what you're comfortable with.</p>
        </section>
      )}
    </>
  );
  const famMembers = family?.members ?? [];
  const famCaps = famMembers.reduce((t, m) => t + m.cap, 0);
  const FAM_LAST: Record<string, string> = {
    topped_up: "Topped up", limit_reached: "Hit this month's limit", cant_pay: "Your wallet couldn't cover a top-up", failed: "A top-up didn't go through",
  };
  const familyView = !family ? <section className="panel"><p className="muted">Loading your family plan…</p></section> : (
    <>
      <section className="panel">
        <h2 className="panel-h">One wallet pays. Nobody runs out.</h2>
        <p className="muted">Add the people you look after. When their data runs low, we top them up from your wallet, within the limits you set. You can take anyone off at any time, and they can leave whenever they want.</p>
      </section>
      {!family.live ? (
        <section className="panel"><h2 className="panel-h">Coming very soon</h2><p className="muted">Family plans switch on as soon as the contract is live.</p></section>
      ) : (
        <>
          {famMembers.length > 0 && (
            <section className="panel">
              <ul className="acts fam">
                {famMembers.map((m) => (
                  <li key={m.address}>
                    <div>
                      <strong>{m.handle ? `@${m.handle}` : short(m.address)}</strong>
                      <span className="muted">
                        {!m.hasSim ? "No eSIM yet" : m.dataUsd !== null ? `${usd(m.dataUsd)} of data left` : "eSIM ready"}
                        {` · ${usd(m.amount)} at a time, up to ${usd(m.cap)} a month · ${usd(m.room)} left this month`}
                      </span>
                      {m.last && FAM_LAST[m.last.outcome] && (
                        <span className="muted">{FAM_LAST[m.last.outcome]}, {new Date(m.last.at).toLocaleDateString(undefined, { day: "numeric", month: "short" })}</span>
                      )}
                    </div>
                    <button className="btn btn-ghost" onClick={() => familyAction("remove", m.address)} disabled={!!famBusy}>{famBusy === `remove:${m.address}` ? "Removing…" : "Remove"}</button>
                  </li>
                ))}
              </ul>
              {(family.allowance ?? 0) < famCaps && (
                <>
                  <p className="muted">Your wallet only lets the plan spend {usd(family.allowance ?? 0)}, less than everyone's monthly limits added up ({usd(famCaps)}).</p>
                  <button className="btn btn-ghost btn-wide" onClick={() => familyAction("allow")} disabled={!!famBusy}>{famBusy === "allow" ? "Working…" : `Let the plan spend up to ${usd(famCaps)}`}</button>
                </>
              )}
            </section>
          )}
          <section className="panel">
            <h2 className="panel-h">Add someone</h2>
            <div className="row"><input value={famWho} onChange={(e) => setFamWho(e.target.value.slice(0, 64))} placeholder="@handle or wallet address" spellCheck={false} autoCapitalize="off" aria-label="Who to add" /></div>
            <div className="row">
              <label className="field-sm">Each top-up<input inputMode="decimal" value={famAmt} onChange={(e) => setFamAmt(e.target.value.replace(/[^0-9.]/g, "").slice(0, 6))} aria-label="Each top-up in dollars" /></label>
              <label className="field-sm">Monthly limit<input inputMode="decimal" value={famCap} onChange={(e) => setFamCap(e.target.value.replace(/[^0-9.]/g, "").slice(0, 7))} aria-label="Monthly limit in dollars" /></label>
            </div>
            <button className="btn btn-primary btn-wide" onClick={() => familyAction("add")} disabled={!!famBusy || famWho.trim().length < 2 || famMembers.length >= 8}>{famBusy === "add" ? "Adding…" : "Add to my plan"}</button>
            <p className="muted">They need a Vado eSIM to be topped up. Paid in USDG from this wallet, only when they're running low. Up to 8 people.</p>
            {famNote && <p className="hint" role="status">{famNote}</p>}
          </section>
        </>
      )}
    </>
  );
  const stamps = account?.passport ?? [];
  const passportView = (
    <section className="panel">
      <h2 className="panel-h">Data passport</h2>
      <p className="muted">{stamps.length === 0 ? "Use your Vado data in a country and open the app there to collect its stamp." : `${stamps.length} ${stamps.length === 1 ? "country" : "countries"} so far. Open the app wherever you land to collect the next one.`}</p>
      {stamps.length > 0 && (
        <ul className="stamps">
          {stamps.map((st, i) => (
            <li key={st.c} className="stamp" style={{ transform: `rotate(${((i * 37) % 17) - 8}deg)` }}>
              <span className="stamp-code">{st.c}</span>
              <span className="stamp-name">{countryName(st.c)}</span>
              <span className="stamp-date">{new Date(st.at).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "2-digit" })}</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
  const shareText = encodeURIComponent("I use Vado: one eSIM that works in 210+ countries, paid from your wallet. Get yours here");
  const rewardsView = !rewards ? <section className="panel"><p className="muted">Loading your points…</p></section> : (
    <>
      <section className="panel vdx">
        <div className="vdx-top">
          <div>
            <span className="vdx-num">{rewards.vdx.toLocaleString()}</span>
            <span className="vdx-unit">VDX</span>
          </div>
          {rewards.multiplier > 1 && <span className="vdx-boost">{rewards.multiplier}x as a VD holder</span>}
        </div>
        <p className="muted">Points you earn on Vado. When claims open, VDX turns into $VD from a pool we buy on the open market. VDX isn't a token and can't be bought anywhere.</p>
        <ul className="vdx-ways">
          <li><strong>10 VDX</strong> for every $1 you load or send</li>
          <li><strong>250 VDX</strong> when a friend you invite makes their first top-up</li>
          <li><strong>50 VDX</strong> for the friend, on that same top-up</li>
        </ul>
      </section>
      {rewards.vd.live && rewards.vd.min && (
        <section className="panel">
          <h2 className="panel-h">{rewards.tier > 0 ? "You're a $VD holder" : "Hold $VD, pay less"}</h2>
          <p className="muted">
            {rewards.tier > 0
              ? `Every top-up is 10% off, and you earn VDX ${rewards.multiplier}x faster.`
              : `Hold ${compact(rewards.vd.min)} $VD in this wallet and every top-up is 10% off, plus 1.25x VDX.${rewards.vd.high ? ` Hold ${compact(rewards.vd.high)} for 1.5x.` : ""}`}
          </p>
          {rewards.tier === 0 && vdToken.pons && <a className="btn btn-primary" href={vdToken.pons} target="_blank" rel="noopener">Buy $VD on Pons</a>}
        </section>
      )}
      <section className="panel">
        <h2 className="panel-h">Invite friends</h2>
        <div className="row">
          <input readOnly value={rewards.link} onFocus={(e) => e.currentTarget.select()} aria-label="Your invite link" />
          <button className="btn btn-ghost" onClick={() => { navigator.clipboard?.writeText(rewards.link).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1600); }).catch(() => {}); }}>{copied ? "Copied" : "Copy"}</button>
        </div>
        <a className="btn btn-primary" href={`https://x.com/intent/post?text=${shareText}&url=${encodeURIComponent(rewards.link)}`} target="_blank" rel="noopener">Share on X</a>
        <p className="muted">{rewards.referrals} of {rewards.maxReferrals} friends joined so far.</p>
      </section>
      {passportView}
      <section className="panel">
        <h2 className="panel-h">Most generous</h2>
        <p className="muted">{rewards.gaveUsd > 0 ? `You've sent ${usd(rewards.gaveUsd)} of data to other people.` : "Send data to anyone, by wallet or X handle, and you'll show up on the board."}</p>
        <a className="btn btn-ghost" href="/top">See the board</a>
      </section>
    </>
  );

  const help = (
    <section className="panel faq">
      <details open>
        <summary>How do I install the eSIM?</summary>
        <p>Open My eSIM and tap Install on this iPhone. On Android, show the QR code and scan it from another screen. Then turn on Data Roaming for the Vado line.</p>
      </details>
      <details>
        <summary>Why does my phone show another network's name?</summary>
        <p>Vado connects you through local carriers, so your phone shows the name of the network you're on in that country.</p>
      </details>
      <details>
        <summary>How do I pay less for the same data?</summary>
        <p>Prices differ by network. The Overview shows the cheapest one where you are. Pick it by hand in your phone's network settings, because phones choose the strongest signal.</p>
      </details>
      <details>
        <summary>My balance looks out of date</summary>
        <p>Usage reaches us a few minutes after it happens, so the balance runs slightly behind.</p>
      </details>
      <details>
        <summary>I paid but nothing showed up</summary>
        <p>Open Activity, choose "Paid but don't see it?" and paste the transaction hash from your wallet. Your payment is recorded on the chain and can always be finished.</p>
      </details>
      <p className="muted">Still stuck? Message <a href="https://x.com/vadodigital" rel="noopener">@vadodigital on X</a>.</p>
    </section>
  );

  const TITLES: Record<View, string> = {
    overview: "", load: hasSim ? "Top up" : "Get your eSIM", send: "Send data",
    esim: "My eSIM", activity: "Activity", rewards: "Rewards", savings: "Savings", family: "Family plan", help: "Help",
  };
  const needsAccount = view === "activity" || view === "rewards" || view === "savings" || view === "family";
  const themeIcon = dark
    ? "M12 4V2m0 20v-2m8-8h2M2 12h2m13.7-5.7 1.4-1.4M4.9 19.1l1.4-1.4m0-11.4L4.9 4.9m14.2 14.2-1.4-1.4M12 16a4 4 0 1 0 0-8 4 4 0 0 0 0 8z"
    : "M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z";

  return (
    <div className="dash">
      {side}
      <main className="dash-main">
        <div className="topbar">
          <a href="/" aria-label="Vado home"><SimMark size={30} /></a>
          <span className="topbar-btns">
            <button onClick={() => go("help")} aria-label="Help"><Icon d="M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zm-2.5-11.5a2.5 2.5 0 1 1 3.5 2.3c-.7.3-1 .8-1 1.7m0 3h.01" /></button>
            <button onClick={toggleDark} aria-label={dark ? "Switch to light mode" : "Switch to dark mode"}><Icon d={themeIcon} /></button>
          </span>
        </div>
        {note && !sheet && <p className="note" role="status">{note}</p>}
        {view === "overview" || isSheet(view) ? overview : (
          <div className="page">
            <h1 className="page-title">{TITLES[view]}</h1>
            {needsAccount && stage !== "in" ? start : (
              <>
                {view === "activity" && activity}
                {view === "rewards" && rewardsView}
                {view === "savings" && savingsView}
                {view === "family" && familyView}
                {view === "help" && help}
              </>
            )}
          </div>
        )}
      </main>
      {sheet && (
        <div className="modal" onPointerDown={(e) => { if (e.target === e.currentTarget) setSheet(null); }}>
          <div className="modal-box" role="dialog" aria-modal="true" aria-label={TITLES[sheet]}>
            <div className="modal-head">
              <h2>{TITLES[sheet]}</h2>
              <button ref={closeBtn} className="modal-x" onClick={() => setSheet(null)} aria-label="Close">
                <Icon d="M6 6l12 12M18 6L6 18" />
              </button>
            </div>
            {note && <p className="note" role="status">{note}</p>}
            {stage !== "in" ? start : (
              <>
                {sheet !== "esim" && card}
                {sheet !== "esim" && load}
                {sheet === "load" && (hasSim || (isOwner && !autoReady)) && auto}
                {sheet === "load" && hasSim && wallet && <RequestLink handle={account?.handle ?? null} wallet={wallet} />}
                {sheet === "esim" && esim}
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
