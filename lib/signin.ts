// Shared by the browser and the server, so it must not import anything Node-only.

export const SIGN_IN_WINDOW_MS = 5 * 60 * 1000;
export const COOKIE = "vado_session";

export function signInMessage(wallet: string, issuedAt: number): string {
  return [
    "Sign in to Vado",
    "",
    "This only proves you own this wallet. It costs nothing and moves no funds.",
    "",
    `Wallet: ${wallet.toLowerCase()}`,
    `Time: ${new Date(issuedAt).toISOString()}`,
  ].join("\n");
}

export function issuedAtIsFresh(issuedAt: number, now = Date.now()): boolean {
  return Number.isFinite(issuedAt) && Math.abs(now - issuedAt) <= SIGN_IN_WINDOW_MS;
}

/** Signed by a wallet to take over the eSIM that was claimed with an X handle. */
export function linkMessage(wallet: string, handle: string, issuedAt: number): string {
  return [
    "Link this wallet to Vado",
    "",
    `This moves the eSIM for @${handle} to this wallet so you can top it up. It costs nothing and moves no funds.`,
    "",
    `Wallet: ${wallet.toLowerCase()}`,
    `Time: ${new Date(issuedAt).toISOString()}`,
  ].join("\n");
}
