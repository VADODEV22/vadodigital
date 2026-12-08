import type { Metadata } from "next";
import Link from "next/link";
import { SimMark } from "../components/SimMark.tsx";
import { boardWithNames, type BoardRow } from "../../lib/rewards.ts";
import { storeFromEnv } from "../../lib/store.ts";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Most generous on Vado",
  description: "The people who've sent the most data to others on Vado.",
  openGraph: { title: "Most generous on Vado", description: "The people who've sent the most data to others.", url: "https://vado.digital/top" },
  twitter: { card: "summary_large_image", site: "@vadodigital", title: "Most generous on Vado" },
};

const who = (r: BoardRow) => (r.handle ? `@${r.handle}` : `${r.wallet.slice(0, 6)}…${r.wallet.slice(-4)}`);
const money = (cents: number) => `$${(cents / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

// Everyone ranked by data they've sent to other people.
export default async function TopPage() {
  const store = storeFromEnv();
  const rows = store ? await boardWithNames(store).catch(() => []) : [];
  return (
    <div className="claim">
      <main className="claim-main">
        <div className="claim-top">
          <Link href="/" className="claim-logo" aria-label="Vado home"><SimMark size={40} /></Link>
        </div>
        <section className="gift-page">
          <h1 className="gift-h">Most generous<span className="gift-soft">on Vado.</span></h1>
          <p className="gift-p">Ranked by data sent to other people, by wallet or X handle.</p>
          {rows.length === 0 ? (
            <p className="gift-p">Nobody's on the board yet. First gift takes the top spot.</p>
          ) : (
            <ol className="top-list">
              {rows.map((r) => (
                <li key={r.wallet}>
                  <span className="top-who">{r.handle ? <a href={`https://x.com/${r.handle}`} rel="noopener">{who(r)}</a> : who(r)}</span>
                  <span className="top-amt">{money(r.cents)}</span>
                </li>
              ))}
            </ol>
          )}
          <Link className="btn btn-primary btn-wide" href="/app">Send someone data</Link>
        </section>
      </main>
    </div>
  );
}
