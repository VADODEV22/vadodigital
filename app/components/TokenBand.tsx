"use client";
import { useState } from "react";

interface Props {
  address: string;
  pons: string | null;
  t: { live: string; sub: string; buy: string; copy: string; copied: string; only: string; f1: string; f2: string; f3: string };
}

const MARK = "M 35,12 L 62,12 L 88,38 L 88,65 A 23 23 0 0 1 65,88 L 35,88 A 23 23 0 0 1 12,65 L 12,35 A 23 23 0 0 1 35,12 Z";

// The $VD strip under the hero: the coin, the contract with a copy button, and where to buy.
export function TokenBand({ address, pons, t }: Props) {
  const [done, setDone] = useState(false);
  const copy = () => {
    navigator.clipboard?.writeText(address).then(() => { setDone(true); setTimeout(() => setDone(false), 1800); }).catch(() => {});
  };
  return (
    <section className="vdband" aria-label="$VD">
      <div className="wrap vdband-in">
        <div className="vdband-main">
          <h2>{t.live}</h2>
          <p className="vdband-sub">{t.sub}</p>
          <div className="vdca">
            <span className="vdca-tag">CA</span>
            <code className="vdca-addr" title={address}>
              <span className="vdca-full">{address}</span>
              <span className="vdca-short">{address.slice(0, 8)}…{address.slice(-6)}</span>
            </code>
            <button type="button" className={`vdca-copy${done ? " is-done" : ""}`} onClick={copy} aria-live="polite">
              {done ? (
                <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" /></svg>
              ) : (
                <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><rect x="8" y="8" width="12" height="12" rx="3" fill="none" stroke="currentColor" strokeWidth="2" /><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2" fill="none" stroke="currentColor" strokeWidth="2" /></svg>
              )}
              <span>{done ? t.copied : t.copy}</span>
            </button>
          </div>
          <div className="vdband-row">
            {pons && <a className="btn vdband-buy" href={pons} target="_blank" rel="noopener">{t.buy}</a>}
            <span className="vdband-only">{t.only}</span>
          </div>
          <ul className="vdfacts">
            <li>{t.f1}</li>
            <li>{t.f2}</li>
            <li>{t.f3}</li>
          </ul>
        </div>
        <div className="vdcoin-wrap" aria-hidden="true">
          <span className="vdring r1"><i /></span>
          <span className="vdring r2"><i /></span>
          <span className="vdring r3"><i /></span>
          <div className="vdcoin">
            <svg viewBox="0 0 100 100"><path d={MARK} fill="#3b4fd2" /></svg>
          </div>
        </div>
      </div>
    </section>
  );
}
