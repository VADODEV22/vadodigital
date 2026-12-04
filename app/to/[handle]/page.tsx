import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ClaimShell } from "../../claim/ClaimShell.tsx";
import { cleanHandle, pendingTotal } from "../../../lib/gifts.ts";
import { storeFromEnv } from "../../../lib/store.ts";

export const dynamic = "force-dynamic";

type Props = { params: Promise<{ handle: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const handle = cleanHandle(decodeURIComponent((await params).handle));
  if (!handle) return {};
  const store = storeFromEnv();
  const waiting = store ? (await pendingTotal(store, handle).catch(() => ({ usd: 0 }))).usd > 0 : false;
  const title = waiting ? `@${handle}, someone sent you internet` : `@${handle} has 0 GB waiting. Tragic.`;
  const description = waiting
    ? "Sign in with X to get it. One eSIM that works in every country. No wallet, no card, no catch."
    : "You could fix that. Send them data that works in every country, straight to their X handle.";
  return { title, description, openGraph: { title, description, url: `https://vado.digital/to/${handle}` }, twitter: { card: "summary_large_image", site: "@vadodigital", title, description } };
}

// A gift page for one X handle: vado.digital/to/name
export default async function GiftPage({ params }: Props) {
  const handle = cleanHandle(decodeURIComponent((await params).handle));
  if (!handle) notFound();
  return (
    <div className="claim">
      <ClaimShell appId={process.env.PRIVY_APP_ID ?? process.env.NEXT_PUBLIC_PRIVY_APP_ID ?? null} handle={handle} />
    </div>
  );
}
