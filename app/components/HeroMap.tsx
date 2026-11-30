"use client";

import { useEffect, useState } from "react";
import { countryName } from "../../lib/countries.ts";
import { WorldMap } from "./WorldMap.tsx";

// The landing hero: the world, coloured by what data costs. Hover for a
// price, tap a country to pin it.
export function HeroMap({ guess }: { guess: string | null }) {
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
    <WorldMap prices={prices} selected={picked} onSelect={setPicked} tone="dark" bare startZoom={narrow ? 2.6 : 1}>
      <p className="map-readout" aria-live="polite">
        {!picked ? "Tap a country to see its price."
          : price === undefined ? `${countryName(picked)}: no coverage yet.`
          : `${countryName(picked)}: $${price.toFixed(2)} per GB. $10 is about ${(10 / price).toFixed(1)} GB.`}
      </p>
    </WorldMap>
  );
}
