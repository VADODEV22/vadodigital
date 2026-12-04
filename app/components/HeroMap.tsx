"use client";

import { useEffect, useState } from "react";
import { countryName } from "../../lib/countries.ts";
import { fill, type Dict, type Lang } from "../../lib/i18n.ts";
import { WorldMap } from "./WorldMap.tsx";

// The landing hero: the world, coloured by what data costs. Hover for a
// price, tap a country to pin it.
export function HeroMap({ guess, lang, t }: { guess: string | null; lang: Lang; t: Pick<Dict, "mapTap" | "mapNone" | "mapPrice" | "keyCheap" | "keyMid" | "keyDear" | "keyNone" | "perGb"> }) {
  const [prices, setPrices] = useState<Record<string, number>>({});
  const [picked, setPicked] = useState(guess ?? "");
  const [narrow, setNarrow] = useState(false);

  useEffect(() => {
    fetch("/api/rates/all")
      .then((r) => (r.ok ? r.json() : null))
      .then((b: { prices?: Record<string, number> } | null) => b?.prices && setPrices(b.prices))
      .catch(() => {});
    const mq = window.matchMedia("(max-width: 899px)");
    const on = () => setNarrow(mq.matches);
    on();
    mq.addEventListener("change", on);
    return () => mq.removeEventListener("change", on);
  }, []);

  const price = picked ? prices[picked] : undefined;
  return (
    <WorldMap prices={prices} selected={picked} onSelect={setPicked} tone="dark" bare words={{ cheap: t.keyCheap, mid: t.keyMid, dear: t.keyDear, none: t.keyNone, perGb: t.perGb, lang }} startZoom={narrow ? 2.6 : 1}>
      <p className="map-readout" aria-live="polite">
        {!picked ? t.mapTap
          : price === undefined ? fill(t.mapNone, { name: countryName(picked, lang) })
          : fill(t.mapPrice, { name: countryName(picked, lang), price: `$${price.toFixed(2)}`, gb: (10 / price).toFixed(1) })}
      </p>
    </WorldMap>
  );
}
