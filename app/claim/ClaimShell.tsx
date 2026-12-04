"use client";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useEffect, useState } from "react";
import { LangSwitch } from "../components/LangSwitch.tsx";
import { browserLang, dict, type Lang } from "../../lib/i18n.ts";
import { SimMark } from "../components/SimMark.tsx";

// The sign-in code is large, so it only loads on this page, in the browser.
const Claim = dynamic(() => import("./Claim.tsx").then((m) => m.Claim), {
  ssr: false,
  loading: () => <p className="gift-p">…</p>,
});

export function ClaimShell({ appId, handle = null }: { appId: string | null; handle?: string | null }) {
  // the page is built once for everyone, so the chosen language is read in the browser
  const [lang, setLang] = useState<Lang>("en");
  useEffect(() => setLang(browserLang()), []);
  const t = dict(lang);
  return (
    <main className="claim-main">
      <div className="claim-top">
        <Link href="/" className="claim-logo" aria-label="Vado home"><SimMark size={40} /></Link>
        <LangSwitch lang={lang} label={t.langLabel} />
      </div>
      {appId ? <Claim appId={appId} t={t} lang={lang} handle={handle} /> : (
        <section className="gift-page">
          <h1 className="gift-h">{t.notOpenH}</h1>
          <p className="gift-p">{t.notOpenP}</p>
        </section>
      )}
    </main>
  );
}
