import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { SimMark } from "../../components/SimMark.tsx";
import { pendingTotal } from "../../../lib/gifts.ts";
import { cleanCode, linkName } from "../../../lib/links.ts";
import { storeFromEnv } from "../../../lib/store.ts";
import { LinkClaimShell } from "./LinkClaimShell.tsx";

export const dynamic = "force-dynamic";

type Props = { params: Promise<{ code: string }> };

export const metadata: Metadata = {
  title: "Someone sent you mobile data",
  description: "Open it to get an eSIM that works in 210+ countries. No card, no plan.",
  openGraph: { title: "Someone sent you mobile data", description: "Open it to get an eSIM that works in 210+ countries.", url: "https://vado.digital" },
  twitter: { card: "summary_large_image", site: "@vadodigital", title: "Someone sent you mobile data" },
  robots: { index: false },
};

// A claim link: vado.digital/g/<code>. Whoever opens it first and signs in gets the data.
export default async function LinkPage({ params }: Props) {
  const code = cleanCode((await params).code);
  if (!code) notFound();
  const store = storeFromEnv();
  const waiting = store ? await pendingTotal(store, linkName(code)).catch(() => null) : null;
  return (
    <div className="claim">
      <main className="claim-main">
        <div className="claim-top">
          <Link href="/" className="claim-logo" aria-label="Vado home"><SimMark size={40} /></Link>
        </div>
        <LinkClaimShell
          appId={process.env.PRIVY_APP_ID ?? process.env.NEXT_PUBLIC_PRIVY_APP_ID ?? null}
          code={code}
          usd={waiting?.usd ?? 0}
          opensAt={waiting?.opensAt ?? null}
        />
      </main>
    </div>
  );
}
