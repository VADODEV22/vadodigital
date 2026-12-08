"use client";
import { useState } from "react";

interface Props { address: string; pons: string | null; t: { live: string; sub: string; buy: string; copy: string; copied: string; only: string } }

// The $VD strip under the hero: the contract, a copy button and where to buy.
export function TokenBand({ address, pons, t }: Props) {
  const [done, setDone] = useState(false);
  const copy = () => {
    navigator.clipboard?.writeText(address).then(() => { setDone(true); setTimeout(() => setDone(false), 1800); }).catch(() => {});
  };
  return (
    <section className="vdband" aria-label="$VD">
      <div className="wrap vdband-in">
        <div className="vdband-words">
          <h2>{t.live}</h2>
          <p>{t.sub}</p>
        </div>
        <div className="vdband-act">
          <div className="vdca">
            <span className="vdca-tag">CA</span>
            <code className="vdca-addr" title={address}>
              <span className="vdca-full">{address}</span>
              <span className="vdca-short">{address.slice(0, 8)}…{address.slice(-6)}</span>
            </code>
            <button type="button" className="vdca-copy" onClick={copy} aria-live="polite">{done ? t.copied : t.copy}</button>
          </div>
          <div className="vdband-row">
            {pons && <a className="btn vdband-buy" href={pons} target="_blank" rel="noopener">{t.buy}</a>}
            <span className="vdband-only">{t.only}</span>
          </div>
        </div>
      </div>
    </section>
  );
}
