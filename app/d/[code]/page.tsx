import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { SimMark } from "../../components/SimMark.tsx";
import { dropState } from "../../../lib/drops.ts";
import { cleanCode } from "../../../lib/links.ts";
import { storeFromEnv } from "../../../lib/store.ts";
import { DropClaimShell } from "./DropClaimShell.tsx";

export const dynamic = "force-dynamic";

type Props = { params: Promise<{ code: string }> };

export const metadata: Metadata = {
  title: "A data drop just landed",
  description: "Free mobile data that works in 210+ countries. First come, first served.",
  openGraph: { title: "A data drop just landed", description: "Free mobile data that works in 210+ countries. First come, first served.", url: "https://vado.digital" },
  twitter: { card: "summary_large_image", site: "@vadodigital", title: "A data drop just landed" },
  robots: { index: false },
};

// A data drop: vado.digital/d/<code>. The first people to open it split it.
export default async function DropPage({ params }: Props) {
  const code = cleanCode((await params).code);
  if (!code) notFound();
  const store = storeFromEnv();
  const s = store ? await dropState(store, code).catch(() => null) : null;
  if (store && !s) notFound();
  return (
    <div className="claim">
      <main className="claim-main">
        <div className="claim-top">
          <Link href="/" className="claim-logo" aria-label="Vado home"><SimMark size={40} /></Link>
        </div>
        <DropClaimShell
          appId={process.env.PRIVY_APP_ID ?? process.env.NEXT_PUBLIC_PRIVY_APP_ID ?? null}
          code={code}
          share={s ? Number(s.meta.shareUnits) / 1e6 : 0}
          n={s?.meta.n ?? 0}
          left={s?.left ?? 0}
          funded={Boolean(s && s.fundedUnits > 0n)}
          note={s?.meta.note ?? null}
        />
      </main>
    </div>
  );
}
