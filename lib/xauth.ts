// "Sign in with X", through Privy. Server only.
import { PrivyClient } from "@privy-io/node";
import { cleanHandle } from "./gifts.ts";

type Env = Record<string, string | undefined>;

export function xConfig(env: Env = process.env): { appId: string; appSecret: string } | null {
  const appId = env.PRIVY_APP_ID ?? env.NEXT_PUBLIC_PRIVY_APP_ID;
  const appSecret = env.PRIVY_APP_SECRET;
  return appId && appSecret ? { appId, appSecret } : null;
}

export interface XUser {
  handle: string;
  /** The X account id. Stays the same if they change their username. */
  subject: string;
  /** The wallet Privy made for them, if it exists yet. */
  wallet: string | null;
}

/** Check a Privy access token and read who signed in. Null if the token is not valid. */
export async function xUser(accessToken: string, env: Env = process.env): Promise<XUser | null> {
  const cfg = xConfig(env);
  if (!cfg || !accessToken) return null;
  const client = new PrivyClient(cfg);
  try {
    const { user_id } = await client.utils().auth().verifyAccessToken(accessToken);
    const user = await client.users()._get(user_id);
    let handle: string | null = null;
    let subject = "";
    let wallet: string | null = null;
    let x: string | null = null;
    for (const a of user.linked_accounts) {
      if (a.type === "twitter_oauth" && "username" in a && a.username) x = String(a.username).toLowerCase();
      if (a.type === "twitter_oauth" && a.username) {
        handle = cleanHandle(a.username);
        subject = a.subject;
      }
      if (a.type === "wallet" && "wallet_client_type" in a && a.wallet_client_type === "privy" && a.chain_type === "ethereum") {
        wallet = a.address.toLowerCase();
      }
    }
    return handle && subject ? { handle, subject, wallet } : null;
  } catch {
    return null;
  }
}

export interface PrivyUser {
  /** Privy's id for the person, the same however they sign in. */
  subject: string;
  wallet: string | null;
  /** Their X username, when they signed in with X. */
  x?: string | null;
}

/** Check a Privy access token for any sign-in method (email, X and so on). */
export async function privyUser(accessToken: string, env: Env = process.env): Promise<PrivyUser | null> {
  const cfg = xConfig(env);
  if (!cfg || !accessToken) return null;
  const client = new PrivyClient(cfg);
  try {
    const { user_id } = await client.utils().auth().verifyAccessToken(accessToken);
    const user = await client.users()._get(user_id);
    let wallet: string | null = null;
    let x: string | null = null;
    for (const a of user.linked_accounts) {
      if (a.type === "twitter_oauth" && "username" in a && a.username) x = String(a.username).toLowerCase();
      if (a.type === "wallet" && "wallet_client_type" in a && a.wallet_client_type === "privy" && a.chain_type === "ethereum") {
        wallet = a.address.toLowerCase();
      }
    }
    return { subject: user_id, wallet, x };
  } catch {
    return null;
  }
}
