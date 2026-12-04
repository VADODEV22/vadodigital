"use client";

import { useEffect } from "react";
import { LANGS, LANG_COOKIE, type Lang } from "../../lib/i18n.ts";

// The visitor's own choice of language. Nothing is guessed.
export function LangSwitch({ lang, label }: { lang: Lang; label: string }) {
  useEffect(() => {
    document.documentElement.lang = lang;
  }, [lang]);
  return (
    <select
      className="lang" aria-label={label} value={lang}
      onChange={(e) => {
        document.cookie = `${LANG_COOKIE}=${e.target.value}; path=/; max-age=31536000; samesite=lax`;
        window.location.reload();
      }}
    >
      {LANGS.map((l) => <option key={l.code} value={l.code}>{l.name}</option>)}
    </select>
  );
}
