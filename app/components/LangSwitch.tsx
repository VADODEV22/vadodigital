"use client";

import { useEffect, useRef, useState } from "react";
import { LANGS, LANG_COOKIE, type Lang } from "../../lib/i18n.ts";

// The visitor's own choice of language. Nothing is guessed.
export function LangSwitch({ lang, label }: { lang: Lang; label: string }) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);

  useEffect(() => {
    document.documentElement.lang = lang;
  }, [lang]);

  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => { if (!root.current?.contains(e.target as Node)) setOpen(false); };
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("pointerdown", away);
    document.addEventListener("keydown", key);
    return () => { document.removeEventListener("pointerdown", away); document.removeEventListener("keydown", key); };
  }, [open]);

  function choose(code: Lang) {
    setOpen(false);
    if (code === lang) return;
    document.cookie = `${LANG_COOKIE}=${code}; path=/; max-age=31536000; samesite=lax`;
    window.location.reload();
  }

  const current = LANGS.find((l) => l.code === lang) ?? LANGS[0];
  return (
    <div className="lang" ref={root}>
      <button type="button" className="lang-btn" aria-label={label} aria-haspopup="listbox" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        <svg className="lang-globe" viewBox="0 0 24 24" aria-hidden="true">
          <circle cx="12" cy="12" r="9" /><path d="M3 12h18M12 3c2.8 3 2.8 15 0 18M12 3c-2.8 3-2.8 15 0 18" />
        </svg>
        <span>{current.name}</span>
        <svg className="lang-chev" viewBox="0 0 12 8" aria-hidden="true"><path d="M1 1.5l5 5 5-5" /></svg>
      </button>
      {open && (
        <ul className="lang-pop" role="listbox" aria-label={label}>
          {LANGS.map((l) => (
            <li key={l.code} role="option" aria-selected={l.code === lang} className={l.code === lang ? "is-on" : ""}>
              <button type="button" onClick={() => choose(l.code)}>
                <span>{l.name}</span>
                {l.code === lang && <svg viewBox="0 0 16 12" aria-hidden="true"><path d="M1.5 6.5l4 4 9-9" /></svg>}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
