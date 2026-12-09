// Send by link: a gift held under a secret code instead of an X handle. Whoever
// opens the link first and signs in owns it. Codes are long enough that they
// can't be guessed.

import { randomBytes } from "node:crypto";
import { keccak256, toBytes } from "viem";
import { keys } from "./gifts.ts";
import type { Store } from "./store.ts";

const ALPHABET = "abcdefghijkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789";

/** A new claim code: 14 characters, about 81 bits. */
export function newCode(): string {
  const bytes = randomBytes(14);
  return Array.from(bytes, (b) => ALPHABET[b % ALPHABET.length]).join("");
}

export function cleanCode(raw: string): string | null {
  return /^[a-zA-Z0-9]{14}$/.test(raw) ? raw : null;
}

/** Gifts for a link are kept under this name, which no X handle can use. */
export const linkName = (code: string) => `~${code}`;

export function linkAddress(code: string): `0x${string}` {
  return `0x${keccak256(toBytes(`vado:link:${code}`)).slice(-40)}`;
}

export async function registerLink(store: Store, code: string): Promise<`0x${string}`> {
  const address = linkAddress(code);
  await store.set(keys.addr(address), linkName(code));
  return address;
}
