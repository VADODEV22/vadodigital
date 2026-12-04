"use client";

import { useEffect, useMemo, useRef, useState } from "react";

type Country = { code: string; name: string };

// A searchable country menu that matches the rest of the app, in place of the
// browser's own dropdown.
export function CountryPicker({
  countries, value, onChange, prices, field = false, searchLabel = "Search countries",
}: {
  searchLabel?: string;
  /** look like a form field instead of a word in a heading */
  field?: boolean;
  countries: Country[];
  value: string;
  onChange: (code: string) => void;
  prices?: Record<string, number>;
}) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const [at, setAt] = useState(0);
  const root = useRef<HTMLSpanElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLUListElement>(null);

  const shown = useMemo(() => {
    const s = q.trim().toLowerCase();
    if (!s) return countries;
    const starts = countries.filter((c) => c.name.toLowerCase().startsWith(s));
    const has = countries.filter((c) => !c.name.toLowerCase().startsWith(s) && c.name.toLowerCase().includes(s));
    return [...starts, ...has];
  }, [countries, q]);

  const current = countries.find((c) => c.code === value);

  useEffect(() => {
    if (!open) return;
    setQ("");
    setAt(Math.max(0, countries.findIndex((c) => c.code === value)));
    // on touch screens, don't throw the keyboard up until they tap the search box
    if (window.matchMedia("(pointer: fine)").matches) input.current?.focus({ preventScroll: true });
    const away = (e: PointerEvent) => {
      if (root.current && !root.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", away);
    return () => document.removeEventListener("pointerdown", away);
  }, [open, countries, value]);

  useEffect(() => {
    if (!open) return;
    const el = list.current?.children[at] as HTMLElement | undefined;
    el?.scrollIntoView({ block: "nearest" });
  }, [at, open, shown]);

  const choose = (code: string) => { onChange(code); setOpen(false); };

  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === "ArrowDown") { e.preventDefault(); setAt((i) => Math.min(shown.length - 1, i + 1)); }
    else if (e.key === "ArrowUp") { e.preventDefault(); setAt((i) => Math.max(0, i - 1)); }
    else if (e.key === "Enter") { e.preventDefault(); const c = shown[at]; if (c) choose(c.code); }
    else if (e.key === "Escape") { e.preventDefault(); setOpen(false); }
  };

  return (
    <span className={`cp${field ? " cp-field" : ""}`} ref={root}>
      <button type="button" className="cp-btn" aria-haspopup="listbox" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        <span suppressHydrationWarning>{current ? current.name : field ? "Choose a country" : "a country"}</span>
        <svg viewBox="0 0 12 8" width="12" height="8" aria-hidden="true"><path d="M1 1l5 5 5-5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" /></svg>
      </button>
      {open && (
        <span className="cp-pop">
          <input
            ref={input} className="cp-search" type="text" placeholder={searchLabel} aria-label={searchLabel}
            value={q} onChange={(e) => { setQ(e.target.value); setAt(0); }} onKeyDown={onKey}
            autoComplete="off" autoCorrect="off" spellCheck={false}
          />
          <ul className="cp-list" role="listbox" ref={list}>
            {shown.map((c, i) => {
              const p = prices?.[c.code];
              return (
                <li
                  key={c.code} role="option" aria-selected={c.code === value}
                  className={`${i === at ? "is-at" : ""}${c.code === value ? " is-on" : ""}`}
                  onPointerMove={() => setAt(i)} onClick={() => choose(c.code)}
                >
                  <span>{c.name}</span>
                  {p !== undefined && <em>${p.toFixed(2)} per GB</em>}
                </li>
              );
            })}
            {shown.length === 0 && <li className="cp-none">No country matches that.</li>}
          </ul>
        </span>
      )}
    </span>
  );
}
