// Wallet sign-in. The eSIM install link lets anyone holding it install the
// eSIM, so it is only shown to someone who proves they control the wallet.
import { createHmac, timingSafeEqual } from "node:crypto";

const WEEK_MS = 7 * 24 * 60 * 60 * 1000;
export { COOKIE, SIGN_IN_WINDOW_MS, issuedAtIsFresh, signInMessage } from "./signin.ts";

function secret(env: Record<string, string | undefined>): string | null {
  // A dedicated SESSION_SECRET wins. Otherwise derive one from the supplier key,
  // which is already a long server-only secret.
  const base = env.SESSION_SECRET ?? env.CITRUS_API_KEY;
  return base ? createHmac("sha256", "vado-session-v1").update(base).digest("hex") : null;
}

function mac(payload: string, key: string): string {
  return createHmac("sha256", key).update(payload).digest("base64url");
}

type Env = Record<string, string | undefined>;

export function createToken(wallet: string, env: Env = process.env, now = Date.now()): string | null {
  const key = secret(env);
  if (!key) return null;
  const payload = `${wallet.toLowerCase()}.${now + WEEK_MS}`;
  return `${payload}.${mac(payload, key)}`;
}

/** Returns the signed-in wallet, or null. */
export function readToken(token: string | undefined, env: Env = process.env, now = Date.now()): string | null {
  const key = secret(env);
  if (!key || !token) return null;
  const parts = token.split(".");
  if (parts.length !== 3) return null;
  const [wallet, exp, sig] = parts as [string, string, string];
  const want = Buffer.from(mac(`${wallet}.${exp}`, key));
  const got = Buffer.from(sig);
  if (want.length !== got.length || !timingSafeEqual(want, got)) return null;
  if (!/^0x[0-9a-f]{40}$/.test(wallet) || Number(exp) < now) return null;
  return wallet;
}
