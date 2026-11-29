// Citrus Mobile reseller API adapter.
//
// VERIFIED against a real account on 2026-11-29:
//   - base URL and Bearer auth
//   - POST /esim/provision, POST /esim/{iccid}/fund with { amount }
//   - GET /rates?country=NG response shape
//   - `wallet_balance_usd` on the SIM, and that charges lag by several minutes
//   - $1.75 fee per provisioned eSIM
//
// NOT YET VERIFIED (field names are not in their docs, so they are read
// tolerantly below; check them against one real response and tighten):
//   - which keys hold the ICCID, QR code and iOS install link on provision
//   - which key holds the balance on GET /wallet/balance

import type { CountryRates, ProvisionedSim, SimStatus, Supplier } from "./types.ts";
import { SupplierError } from "./types.ts";

export const CITRUS_BASE_URL = "https://citrusmobile.com/api/v2/reseller";
/** What Citrus charges us for every eSIM we create, in USD. */
export const CITRUS_SIM_COST_USD = 1.75;

type FetchLike = (url: string, init?: RequestInit) => Promise<Response>;

export interface CitrusOptions {
  apiKey: string;
  baseUrl?: string;
  fetch?: FetchLike;
}

export class CitrusSupplier implements Supplier {
  readonly name = "citrus";
  private readonly apiKey: string;
  private readonly baseUrl: string;
  private readonly fetchImpl: FetchLike;

  constructor(opts: CitrusOptions) {
    if (!opts.apiKey) throw new Error("Citrus API key is missing");
    this.apiKey = opts.apiKey;
    this.baseUrl = (opts.baseUrl ?? CITRUS_BASE_URL).replace(/\/+$/, "");
    this.fetchImpl = opts.fetch ?? ((url, init) => fetch(url, init));
  }

  async provision(input: { reference?: string; label?: string } = {}): Promise<ProvisionedSim> {
    const body: Record<string, string> = {};
    if (input.reference) body.end_user_reference = input.reference;
    if (input.label) body.label = input.label;
    const raw = await this.request("POST", "/esim/provision", body);

    const iccid = findString(raw, (k, v) => k.toLowerCase() === "iccid" && /^\d{18,22}$/.test(v));
    if (!iccid) throw new SupplierError("Citrus provision response had no ICCID", 200, safeJson(raw));
    return {
      iccid,
      qrDataUrl: findString(raw, (_k, v) => v.startsWith("data:image")),
      iosInstallUrl: findString(raw, (_k, v) => /^https:\/\/esimsetup\.apple\.com\//.test(v))
        ?? findString(raw, (k, v) => /install|ios/i.test(k) && v.startsWith("https://")),
      raw,
    };
  }

  async fund(iccid: string, amountUsd: number): Promise<void> {
    if (!(amountUsd > 0)) throw new Error("fund amount must be positive");
    await this.request("POST", `/esim/${encodeURIComponent(iccid)}/fund`, { amount: amountUsd });
  }

  async getSim(iccid: string): Promise<SimStatus> {
    const raw = await this.request("GET", `/esim/${encodeURIComponent(iccid)}`);
    const balance = findNumber(raw, (k) => k === "wallet_balance_usd");
    if (balance === null) throw new SupplierError("Citrus SIM response had no balance", 200, safeJson(raw));
    return {
      iccid,
      balanceUsd: balance,
      chargedUsd: findNumber(raw, (k) => k === "total_data_charged_usd"),
      raw,
    };
  }

  async setEnabled(iccid: string, enabled: boolean): Promise<void> {
    await this.request("POST", `/esim/${encodeURIComponent(iccid)}/${enabled ? "enable" : "disable"}`);
  }

  async getRates(iso2?: string): Promise<CountryRates[]> {
    const q = iso2 ? `?country=${encodeURIComponent(iso2.toUpperCase())}` : "";
    const raw = (await this.request("GET", `/rates${q}`)) as { countries?: unknown };
    const list = Array.isArray(raw?.countries) ? raw.countries : [];
    return list.map((c: any): CountryRates => ({
      name: String(c.name ?? ""),
      iso2: String(c.iso2 ?? ""),
      hasData: Boolean(c.has_data),
      cheapestPerGbUsd: typeof c.cheapest_per_gb_usd === "number" ? c.cheapest_per_gb_usd : null,
      cheapestOperator: typeof c.cheapest_operator === "string" ? c.cheapest_operator : null,
      networks: (Array.isArray(c.networks) ? c.networks : []).map((n: any) => ({
        operator: String(n.operator ?? ""),
        perMbUsd: Number(n.per_mb_usd),
        perGbUsd: Number(n.per_gb_usd),
      })),
    }));
  }

  async getAccountBalanceUsd(): Promise<number | null> {
    const raw = await this.request("GET", "/wallet/balance");
    return findNumber(raw, (k) => /^(balance|balance_usd|wallet_balance_usd|available_usd)$/.test(k));
  }

  private async request(method: "GET" | "POST", path: string, body?: unknown): Promise<unknown> {
    const res = await this.fetchImpl(this.baseUrl + path, {
      method,
      headers: {
        Authorization: `Bearer ${this.apiKey}`,
        ...(body !== undefined ? { "Content-Type": "application/json" } : {}),
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    const text = await res.text();
    if (!res.ok) {
      const ra = Number(res.headers.get("retry-after"));
      throw new SupplierError(
        `Citrus ${method} ${path} failed with ${res.status}`,
        res.status,
        text.slice(0, 500),
        Number.isFinite(ra) && ra > 0 ? ra : null,
      );
    }
    if (!text) return null;
    try {
      return JSON.parse(text);
    } catch {
      throw new SupplierError(`Citrus ${method} ${path} returned non-JSON`, res.status, text.slice(0, 500));
    }
  }
}

// ── tolerant readers for responses whose exact shape we have not pinned down ──

function walk(value: unknown, visit: (key: string, v: unknown) => boolean, key = "", depth = 0): boolean {
  if (depth > 6) return false;
  if (visit(key, value)) return true;
  if (Array.isArray(value)) return value.some((v) => walk(v, visit, key, depth + 1));
  if (value && typeof value === "object") {
    return Object.entries(value).some(([k, v]) => walk(v, visit, k, depth + 1));
  }
  return false;
}

function findString(obj: unknown, match: (key: string, v: string) => boolean): string | null {
  let out: string | null = null;
  walk(obj, (k, v) => {
    if (typeof v === "string" && match(k, v)) {
      out = v;
      return true;
    }
    return false;
  });
  return out;
}

function findNumber(obj: unknown, match: (key: string) => boolean): number | null {
  let out: number | null = null;
  walk(obj, (k, v) => {
    if (!match(k)) return false;
    const n = typeof v === "number" ? v : typeof v === "string" && v.trim() !== "" ? Number(v) : NaN;
    if (Number.isFinite(n)) {
      out = n;
      return true;
    }
    return false;
  });
  return out;
}

function safeJson(v: unknown): string {
  try {
    // never echo a QR image or activation data into logs
    return JSON.stringify(v, (_k, x) => (typeof x === "string" && x.length > 80 ? "[redacted]" : x)).slice(0, 500);
  } catch {
    return "";
  }
}
