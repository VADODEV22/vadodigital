import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { SimMark } from "../../components/SimMark.tsx";
import { cleanHandle } from "../../../lib/gifts.ts";

export const dynamic = "force-dynamic";

type Props = { params: Promise<{ who: string }>; searchParams: Promise<{ a?: string; m?: string }> };

function parse(raw: string) {
  const v = decodeURIComponent(raw).trim();
  if (/^0x[0-9a-fA-F]{40}$/.test(v)) return { send: v, name: `${v.slice(0, 6)}…${v.slice(-4)}` };
  const h = cleanHandle(v.replace(/^@/, ""));
  return h ? { send: `@${h}`, name: `@${h}` } : null;
}

export async function generateMetadata({ params, searchParams }: Props): Promise<Metadata> {
  const who = parse((await params).who);
  const a = Number((await searchParams).a);
  const title = who ? `${who.name} is asking for ${a > 0 ? `$${a} of ` : ""}mobile data` : "Top up someone's data";
  return {
    title,
    description: "Top them up in a few taps. Their data works in 210+ countries.",
    openGraph: { title, description: "Top them up in a few taps. Their data works in 210+ countries.", url: "https://vado.digital" },
    twitter: { card: "summary_large_image", site: "@vadodigital", title },
    robots: { index: false },
  };
}

// A "top me up" link: vado.digital/r/@handle?a=10&m=note. Anyone can pay it from their wallet.
export default async function RequestPage({ params, searchParams }: Props) {
  const who = parse((await params).who);
  if (!who) notFound();
  const sp = await searchParams;
  const a = Number(sp.a);
  const amount = a >= 2 && a <= 1000 ? String(Math.round(a * 100) / 100) : null;
  const note = (sp.m ?? "").slice(0, 120).trim() || null;
  const q = new URLSearchParams({ send: who.send, ...(amount ? { amt: amount } : {}), ...(note ? { note: `For: ${note}`.slice(0, 120) } : {}) });
  return (
    <div className="claim">
      <main className="claim-main">
        <div className="claim-top">
          <Link href="/" className="claim-logo" aria-label="Vado home"><SimMark size={40} /></Link>
        </div>
        <section className="gift-page">
          <h1 className="gift-h">{who.name}<span className="gift-soft">is asking for {amount ? `$${amount} of ` : ""}data.</span></h1>
          {note ? <p className="gift-p">"{note}"</p> : null}
          <p className="gift-p">Top them up with USDG from your wallet. It lands on their eSIM, which works in 210+ countries.</p>
          <Link className="btn btn-primary btn-wide" href={`/app?${q.toString()}`}>Top them up</Link>
        </section>
      </main>
    </div>
  );
}
