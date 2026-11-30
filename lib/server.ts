// What the server needs to take payments and deliver eSIMs.
import { storeFromEnv, type Store } from "./store.ts";
import { CitrusSupplier } from "./supplier/citrus.ts";
import type { Supplier } from "./supplier/types.ts";

export function deps(): { store: Store; supplier: Supplier } | null {
  const store = storeFromEnv();
  const key = process.env.CITRUS_API_KEY;
  if (!store || !key) return null;
  return { store, supplier: new CitrusSupplier({ apiKey: key }) };
}

export function missing(): string[] {
  const out: string[] = [];
  if (!process.env.CITRUS_API_KEY) out.push("supplier key");
  if (!storeFromEnv()) out.push("database");
  return out;
}
