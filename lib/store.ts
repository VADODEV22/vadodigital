// Small key-value store used for payment records, eSIM records and locks.
// Production uses Upstash Redis over REST (added from Vercel's Storage tab).

export interface Store {
  get(key: string): Promise<string | null>;
  /** Returns false when `nx` is set and the key already exists. */
  set(key: string, value: string, opts?: { nx?: boolean; exSec?: number }): Promise<boolean>;
  del(key: string): Promise<void>;
  getDel(key: string): Promise<string | null>;
  incrBy(key: string, by: number): Promise<number>;
}

export class MemoryStore implements Store {
  readonly data = new Map<string, string>();
  async get(key: string) {
    return this.data.get(key) ?? null;
  }
  async set(key: string, value: string, opts?: { nx?: boolean }) {
    if (opts?.nx && this.data.has(key)) return false;
    this.data.set(key, value);
    return true;
  }
  async del(key: string) {
    this.data.delete(key);
  }
  async getDel(key: string) {
    const v = this.data.get(key) ?? null;
    this.data.delete(key);
    return v;
  }
  async incrBy(key: string, by: number) {
    const n = Number(this.data.get(key) ?? "0") + by;
    this.data.set(key, String(n));
    return n;
  }
}

class UpstashStore implements Store {
  private readonly url: string;
  private readonly token: string;
  constructor(url: string, token: string) {
    this.url = url.replace(/\/+$/, "");
    this.token = token;
  }

  private async cmd(args: (string | number)[]): Promise<unknown> {
    const res = await fetch(this.url, {
      method: "POST",
      headers: { Authorization: `Bearer ${this.token}`, "Content-Type": "application/json" },
      body: JSON.stringify(args.map(String)),
      cache: "no-store",
    });
    if (!res.ok) throw new Error(`store error ${res.status}`);
    const body = (await res.json()) as { result?: unknown; error?: string };
    if (body.error) throw new Error("store error");
    return body.result ?? null;
  }

  async get(key: string) {
    return (await this.cmd(["GET", key])) as string | null;
  }
  async set(key: string, value: string, opts?: { nx?: boolean; exSec?: number }) {
    const args: (string | number)[] = ["SET", key, value];
    if (opts?.nx) args.push("NX");
    if (opts?.exSec) args.push("EX", opts.exSec);
    return (await this.cmd(args)) === "OK";
  }
  async del(key: string) {
    await this.cmd(["DEL", key]);
  }
  async getDel(key: string) {
    return (await this.cmd(["GETDEL", key])) as string | null;
  }
  async incrBy(key: string, by: number) {
    return Number(await this.cmd(["INCRBY", key, Math.trunc(by)]));
  }
}

export function storeFromEnv(env: Record<string, string | undefined> = process.env): Store | null {
  const url = env.KV_REST_API_URL ?? env.UPSTASH_REDIS_REST_URL;
  const token = env.KV_REST_API_TOKEN ?? env.UPSTASH_REDIS_REST_TOKEN;
  return url && token ? new UpstashStore(url, token) : null;
}
