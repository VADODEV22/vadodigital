"use client";
import Link from "next/link";
import { fill, type Dict } from "../../lib/i18n.ts";

export interface Result { handle: string; wallet: string; linked: boolean; delivered: number; usd: number; waiting: number; newSim: boolean; notes?: { from: string; note: string }[] }
export interface Account { sim: { installUrl: string | null; qr: string | null } | null; balanceUsd?: number | null }
export type Phase = "idle" | "checking" | "done" | "error";

const SIM = "M 35,12 L 62,12 L 88,38 L 88,65 A 23 23 0 0 1 65,88 L 35,88 A 23 23 0 0 1 12,65 L 12,35 A 23 23 0 0 1 35,12 Z";
const usd = (n: number) => (n % 1 ? `$${n.toFixed(2)}` : `$${n}`);
const short = (a: string) => `${a.slice(0, 6)}…${a.slice(-4)}`;
const gbText = (n: number) => (n >= 10 ? n.toFixed(0) : n.toFixed(1));
const round = (n: number) => (n >= 100 ? Math.round(n / 10) * 10 : Math.max(1, Math.round(n))).toLocaleString("en-US");

// The gift: a SIM card still in its plastic holder. Signing in pops it out.
function Holder({ amount, word, out, onTap }: { amount: string; word: string; out: boolean; onTap?: () => void }) {
  return (
    <button type="button" className={`gift${out ? " is-out" : ""}`} onClick={onTap} disabled={!onTap} aria-label={`${amount} ${word}`}>
      <span className="gift-amount">{amount}</span>
      <span className="gift-word">{word}</span>
      <span className="gift-slot" aria-hidden="true">
        <svg viewBox="0 0 100 100"><path d={SIM} /></svg>
      </span>
      <span className="gift-sim" aria-hidden="true">
        <svg viewBox="0 0 100 100">
          <path d={SIM} className="gift-sim-body" />
          <rect x="33" y="40" width="34" height="28" rx="6" className="gift-chip" />
          <path d="M33 54h34M50 40v28" className="gift-chip-line" />
        </svg>
      </span>
    </button>
  );
}

export function GiftView(p: {
  t: Dict;
  /** the handle in the link, if this is someone's own gift page */
  handle: string | null;
  /** what is waiting for that handle, before anyone signs in */
  pending: { usd: number } | null;
  /** price per GB where the visitor is, for turning dollars into gigabytes */
  place: { name: string; perGb: number } | null;
  ready: boolean;
  phase: Phase;
  error: string | null;
  result: Result | null;
  account: Account | null;
  linking: boolean;
  linkNote: string | null;
  onSignIn: () => void;
  onLink: () => void;
  onSignOut: () => void;
}) {
  const { t } = p;
  const gb = (dollars: number) => (p.place && p.place.perGb > 0 ? dollars / p.place.perGb : null);

  if (p.phase === "error") {
    return (
      <section className="gift-page">
        <h1 className="gift-h">{t.failH}</h1>
        <p className="gift-p">{p.error}</p>
        <button className="btn btn-outline btn-wide" onClick={p.onSignOut}>{t.signOut}</button>
      </section>
    );
  }

  // signed in and checked
  if (p.phase === "done" && p.result) {
    const r = p.result;
    const sim = p.account?.sim ?? null;
    const got = r.delivered > 0;
    const g = got ? gb(r.usd) : null;
    const amt = g ? `${gbText(g)} GB` : usd(r.usd);
    const share = `https://x.com/intent/post?text=${encodeURIComponent(fill(t.shareText, { amt }))}&url=${encodeURIComponent("https://vado.digital")}`;
    return (
      <section className="gift-page">
        {p.handle && p.handle !== r.handle && <p className="gift-note">{fill(t.wrongH, { h: p.handle, me: r.handle })}</p>}
        <h1 className="gift-h">{got ? t.poppedH : sim ? t.yours : fill(t.zeroH, { h: r.handle })}</h1>
        {got && <Holder amount={usd(r.usd)} word={t.onCard} out />}
        {r.notes?.map((n, i) => (
          <figure className="gift-quote" key={i}>
            <blockquote>{n.note}</blockquote>
            <figcaption>{fill(t.noteFrom, { w: short(n.from) })}</figcaption>
          </figure>
        ))}
        {got && g && p.place && (
          <>
            <p className="gift-p">{fill(t.aboutGb, { gb: gbText(g), name: p.place.name })}</p>
            <ul className="gift-fun">
              <li>{fill(t.funScroll, { n: round(g) })}</li>
              <li>{fill(t.funMaps, { n: round(g * 200) })}</li>
              <li>{fill(t.funVoice, { n: round(g * 1000) })}</li>
            </ul>
          </>
        )}
        {!sim && <p className="gift-p">{r.waiting > 0 ? t.onWay : fill(t.nobody, { h: r.handle })}</p>}
        {sim && (
          <>
            {!got && typeof p.account?.balanceUsd === "number" && <p className="gift-p">{fill(t.balance, { usd: usd(p.account.balanceUsd) })}</p>}
            {sim.installUrl && <a className="btn btn-primary btn-wide" href={sim.installUrl}>{t.install}</a>}
            {sim.qr && (
              <details className="claim-qr">
                <summary>{t.qr}</summary>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={sim.qr} alt="" width={220} height={220} />
              </details>
            )}
            <div className="gift-roam">
              <strong>{t.roamH}</strong>
              <p>{t.roamP}</p>
            </div>
            {r.waiting > 0 && <p className="gift-p">{t.stillAdding}</p>}
            <div className="gift-row">
              {got && <a className="btn btn-paper" href={share} target="_blank" rel="noopener">{t.share}</a>}
              <Link className="btn btn-outline" href="/app">{t.passOn}</Link>
            </div>
          </>
        )}
        {r.linked ? (
          <div className="gift-link">
            <p className="gift-p">{fill(t.linked, { w: short(r.wallet) })}</p>
            <Link className="btn btn-outline btn-wide" href="/app">{t.openAccount}</Link>
          </div>
        ) : sim ? (
          <div className="gift-link">
            <strong>{t.wantTopUp}</strong>
            <p className="gift-p">{t.linkP}</p>
            <button className="btn btn-outline btn-wide" onClick={p.onLink} disabled={p.linking}>{p.linking ? t.checkWallet : t.linkBtn}</button>
            {p.linkNote && <p className="gift-p" role="status">{p.linkNote}</p>}
          </div>
        ) : null}
        <button className="gift-out" onClick={p.onSignOut}>{fill(t.signedAs, { h: r.handle })} · {t.signOut}</button>
      </section>
    );
  }

  const busy = p.phase === "checking";
  const signIn = p.ready && !busy ? p.onSignIn : undefined;

  // a handle's page with nothing waiting: invite the visitor to change that
  if (p.handle && p.pending && p.pending.usd <= 0) {
    return (
      <section className="gift-page">
        <h1 className="gift-h">{fill(t.zeroH, { h: p.handle })}</h1>
        <Holder amount="0 GB" word="" out={false} />
        <p className="gift-p">{t.zeroP}</p>
        <Link className="btn btn-primary btn-wide" href={`/app?send=@${p.handle}`}>{fill(t.buyGb, { h: p.handle })}</Link>
        <button className="btn btn-outline btn-wide" onClick={signIn} disabled={!signIn}>{busy ? t.checking : fill(t.itsMe, { h: p.handle })}</button>
      </section>
    );
  }

  const known = p.handle && p.pending && p.pending.usd > 0 ? p.pending.usd : null;
  return (
    <section className="gift-page">
      <h1 className="gift-h">
        {p.handle ? <><span className="gift-soft">{fill(t.hiHandle, { h: p.handle })}</span> {t.sentYou}</> : t.genericH}
      </h1>
      <Holder amount={known ? usd(known) : "?"} word={known ? t.onCard : ""} out={false} onTap={signIn} />
      <p className="gift-p">{known ? fill(t.waiting, { usd: usd(known) }) : t.genericP}</p>
      <button className="btn btn-primary btn-wide" onClick={signIn} disabled={!signIn}>{busy ? t.checking : known ? t.pop : t.signIn}</button>
      {p.handle && <Link className="btn btn-outline btn-wide" href={`/app?send=@${p.handle}`}>{fill(t.buyGb, { h: p.handle })}</Link>}
    </section>
  );
}
