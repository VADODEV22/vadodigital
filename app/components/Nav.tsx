"use client";

import { useEffect, useState } from "react";
import type { Lang } from "../../lib/i18n.ts";
import { LangSwitch } from "./LangSwitch.tsx";
import { SimMark } from "./SimMark.tsx";

// Sits over the dark hero, then turns solid once you scroll past it.
export function Nav({ lang, t }: { lang: Lang; t: { rates: string; open: string; label: string } }) {
  const [solid, setSolid] = useState(false);
  useEffect(() => {
    const on = () => setSolid(window.scrollY > window.innerHeight * 0.7);
    on();
    window.addEventListener("scroll", on, { passive: true });
    return () => window.removeEventListener("scroll", on);
  }, []);
  return (
    <nav className={`nav${solid ? " is-solid" : ""}`}>
      <a className="nav-logo" href="/" aria-label="Vado home"><SimMark size={34} /></a>
      <div className="nav-right">
        <a className="nav-link" href="#rates">{t.rates}</a>
        <LangSwitch lang={lang} label={t.label} />
        <a className="btn btn-primary btn-small" href="/app">{t.open}</a>
      </div>
    </nav>
  );
}
