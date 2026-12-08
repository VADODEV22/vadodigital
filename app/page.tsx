import { cookies, headers } from "next/headers";
import { HeroMap } from "./components/HeroMap.tsx";
import { Nav } from "./components/Nav.tsx";
import { RatesChecker } from "./components/RatesChecker.tsx";
import { SimMark } from "./components/SimMark.tsx";
import { TokenBand } from "./components/TokenBand.tsx";
import vd from "../lib/vdtoken.json" with { type: "json" };
import { coverageClaim } from "../lib/allrates.ts";
import { isCountryCode } from "../lib/countries.ts";
import { LANG_COOKIE, dict, fill, pickLang } from "../lib/i18n.ts";

export default async function Home() {
  const h = await headers();
  const raw = h.get("x-vercel-ip-country") ?? "";
  const guess = isCountryCode(raw) ? raw.toUpperCase() : null;
  const countries = await coverageClaim();
  const lang = pickLang((await cookies()).get(LANG_COOKIE)?.value);
  const t = dict(lang);

  return (
    <>
      <Nav lang={lang} t={{ open: t.navOpen, label: t.langLabel }} />
      <header className="hero">
        <div className="hero-top">
          <h1>
            <span className="h1-soft">{t.h1a}</span>
            <span>{t.h1b}</span>
          </h1>
          <div className="hero-side">
            <p className="lede">
              {countries ? fill(t.ledeN, { n: countries }) : t.ledeAny}
            </p>
            <div className="hero-actions">
              <a className="btn btn-primary" href="/app">{t.cta}</a>
              <a className="btn btn-outline" href="#rates">{t.check}</a>
            </div>
          </div>
        </div>
        <div className="hero-map">
          <HeroMap guess={guess} lang={lang} t={{ mapTap: t.mapTap, mapNone: t.mapNone, mapPrice: t.mapPrice, keyCheap: t.keyCheap, keyMid: t.keyMid, keyDear: t.keyDear, keyNone: t.keyNone, perGb: t.perGb }} />
        </div>
      </header>

      {vd.address && (
        <TokenBand address={vd.address} pons={vd.pons} t={{ live: t.vdLive, sub: t.vdSub, buy: t.vdBuy, copy: t.vdCopy, copied: t.vdCopied, only: t.vdOnly, f1: t.vdF1, f2: t.vdF2, f3: t.vdF3 }} />
      )}

      <main>
        <section className="band">
          <div className="wrap">
            <h2 className="never">
              <span>{t.never1}</span>
              <span>{t.never2}</span>
              <span>{t.never3}</span>
            </h2>
            <div className="claims">
              <div>
                <h3>{t.c1h}</h3>
                <p>{t.c1p}</p>
              </div>
              <div>
                <h3>{t.c2h}</h3>
                <p>{t.c2p}</p>
              </div>
              <div>
                <h3>{t.c3h}</h3>
                <p>{t.c3p}</p>
              </div>
            </div>
          </div>
        </section>

        <section id="rates" className="band band-stone">
          <div className="wrap split">
            <div>
              <h2>{t.ratesH}</h2>
              <p className="band-lede">
                {t.ratesP}
              </p>
            </div>
            <RatesChecker guess={guess} lang={lang} t={t} />
          </div>
        </section>

        <section className="band">
          <div className="wrap">
            <h2>{t.stepsH}</h2>
            <ol className="steps">
              <li><span><strong>{t.s1b}</strong> {t.s1}</span></li>
              <li><span><strong>{t.s2b}</strong> {t.s2}</span></li>
              <li><span><strong>{t.s3b}</strong> {t.s3}</span></li>
              <li><span><strong>{t.s4b}</strong> {t.s4}</span></li>
            </ol>
          </div>
        </section>

        <section className="band band-stone">
          <div className="wrap qa">
            <h2>{t.faqH}</h2>
            <div className="faq">
              {([[t.q1, t.a1], [t.q2, t.a2], [t.q3, t.a3], [t.q4, t.a4], [t.q5, t.a5], [t.q6, t.a6]] as const).map(([q, a], i) => (
                <details key={q} open={i === 0}>
                  <summary>{q}</summary>
                  <p>{a}</p>
                </details>
              ))}
            </div>
          </div>
        </section>

        <section className="cta">
          <div className="wrap cta-in">
            <p className="cta-line">{t.ctaLine}</p>
            <a className="btn btn-paper" href="/app">{t.cta}</a>
          </div>
        </section>
      </main>

      <footer className="foot">
        <div className="wrap foot-in">
          <SimMark size={40} />
          <p>{t.footBuilt}</p>
          <p className="foot-note">
            {t.footNote}
          </p>
          <a href="https://x.com/vadodigital" rel="noopener">{t.footX}</a>
        </div>
      </footer>
    </>
  );
}
