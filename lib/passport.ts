// The data passport: a stamp for each country you've used Vado data in.
//
// The supplier doesn't say where data was used, so a stamp needs two things
// at once: the app is opened from that country, and the eSIM has used data
// since the last time we looked (or has used some, on the first look).
// Location comes from the visitor's IP, so stamps are for fun and earn nothing.

import type { Store } from "./store.ts";

export interface Stamp { c: string; at: string }
export interface Passport { stamps: Stamp[]; used: number | null }

const key = (w: string) => `pass:${w.toLowerCase()}`;

export async function passportOf(store: Store, wallet: string): Promise<Passport> {
  const raw = await store.get(key(wallet));
  return raw ? (JSON.parse(raw) as Passport) : { stamps: [], used: null };
}

/**
 * Look at the eSIM's total spend from a country. Returns the passport and the
 * new stamp, if this visit earned one.
 */
export async function visit(store: Store, wallet: string, country: string | null, chargedUsd: number | null, now = new Date()): Promise<{ passport: Passport; fresh: string | null }> {
  const p = await passportOf(store, wallet);
  if (chargedUsd === null) return { passport: p, fresh: null };
  const usedSince = p.used === null ? chargedUsd > 0 : chargedUsd > p.used + 0.001;
  let fresh: string | null = null;
  if (country && usedSince && !p.stamps.some((s) => s.c === country)) {
    fresh = country;
    p.stamps = [...p.stamps, { c: country, at: now.toISOString() }];
  }
  if (fresh || p.used !== chargedUsd) {
    p.used = chargedUsd;
    await store.set(key(wallet), JSON.stringify(p));
  }
  return { passport: p, fresh };
}
