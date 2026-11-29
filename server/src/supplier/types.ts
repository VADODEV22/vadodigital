// Everything the rest of Vado knows about a data supplier.
// To switch suppliers, write a new file that implements `Supplier`.

export interface ProvisionedSim {
  iccid: string;
  /** One-tap install link for iPhone, when the supplier gives one. */
  iosInstallUrl: string | null;
  /** QR code as a data: URL, for Android and as a fallback. */
  qrDataUrl: string | null;
  raw: unknown;
}

export interface SimStatus {
  iccid: string;
  /** Balance left on this SIM, in USD. */
  balanceUsd: number;
  /** Lifetime data charges on this SIM, in USD. Lags real usage by minutes. */
  chargedUsd: number | null;
  raw: unknown;
}

export interface NetworkRate {
  operator: string;
  perMbUsd: number;
  perGbUsd: number;
}

export interface CountryRates {
  name: string;
  iso2: string;
  hasData: boolean;
  cheapestPerGbUsd: number | null;
  cheapestOperator: string | null;
  networks: NetworkRate[];
}

export interface Supplier {
  readonly name: string;
  provision(input?: { reference?: string; label?: string }): Promise<ProvisionedSim>;
  /** Move `amountUsd` from our supplier balance onto one SIM. */
  fund(iccid: string, amountUsd: number): Promise<void>;
  getSim(iccid: string): Promise<SimStatus>;
  /** Pause or resume data on one SIM. */
  setEnabled(iccid: string, enabled: boolean): Promise<void>;
  /** Rates for one country (ISO2), or every country when omitted. */
  getRates(iso2?: string): Promise<CountryRates[]>;
  /** What is left in our own supplier account, in USD. */
  getAccountBalanceUsd(): Promise<number | null>;
}

export class SupplierError extends Error {
  readonly status: number;
  readonly body: string;
  /** Seconds to wait before retrying, when the supplier says so (HTTP 429). */
  readonly retryAfterSec: number | null;

  constructor(message: string, status: number, body: string, retryAfterSec: number | null = null) {
    super(message);
    this.name = "SupplierError";
    this.status = status;
    this.body = body;
    this.retryAfterSec = retryAfterSec;
  }
}
