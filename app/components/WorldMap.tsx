"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { CENTROIDS } from "../../lib/centroids.ts";
import { countryName } from "../../lib/countries.ts";

// A flat world map made of dots. Each dot knows its country, so whole
// countries can be coloured by price, hovered and picked.

const LAT_TOP = 84, LAT_BOTTOM = -58;
const SPAN = LAT_TOP - LAT_BOTTOM;
const TONES = {
  light: { cheap: "#3b4fd2", mid: "#7c8ce6", dear: "#b7c0f1", none: "#d3cfc5", picked: "#1f1e1c", hover: "#1e2e83" },
  dark: { cheap: "#a3bafe", mid: "#6c80e6", dear: "#4353b4", none: "#474541", picked: "#f2f1ec", hover: "#ffffff" },
};
type ColorKey = keyof typeof TONES.light;

interface Land { codes: string[]; dots: number[] }

const px = (lon: number) => (lon + 180) / 360;
const py = (lat: number) => (LAT_TOP - lat) / SPAN;

const WORDS = { cheap: "Cheaper", mid: "Mid", dear: "Pricier", none: "No coverage", perGb: "per GB", lang: "en" };

export function WorldMap({ prices, selected, onSelect, tone = "light", bare = false, startZoom = 1, words = WORDS, children }: {
  /** the few words on the map, for other languages */
  words?: typeof WORDS;
  prices: Record<string, number>;
  selected: string;
  onSelect: (code: string) => void;
  /** dark is for the landing hero, light for the dashboard */
  /** "night" is the dark dashboard: dark dots, but the card follows the page colours */
  tone?: "light" | "dark" | "night";
  /** no card around it and no zoom buttons */
  bare?: boolean;
  startZoom?: number;
  /** extra content for the footer row, next to the colour key */
  children?: React.ReactNode;
}) {
  const COLORS = TONES[tone === "night" ? "dark" : tone];
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [land, setLand] = useState<Land | null>(null);
  const [hover, setHover] = useState<{ code: string; x: number; y: number } | null>(null);
  const [zoom, setZoom] = useState(startZoom);
  useEffect(() => setZoom(startZoom), [startZoom]);
  const [size, setSize] = useState({ w: 0, h: 0 });

  useEffect(() => {
    fetch("/land.json").then((r) => r.json()).then(setLand).catch(() => {});
  }, []);

  // price bands: cheapest third, middle third, priciest third
  const bands = useMemo(() => {
    const v = Object.values(prices).sort((a, b) => a - b);
    if (v.length < 3) return { a: Infinity, b: Infinity };
    return { a: v[Math.floor(v.length / 3)]!, b: v[Math.floor((v.length * 2) / 3)]! };
  }, [prices]);

  useEffect(() => {
    const c = canvasRef.current;
    if (!c) return;
    const ro = new ResizeObserver(() => setSize({ w: c.clientWidth, h: c.clientHeight }));
    ro.observe(c);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    const c = canvasRef.current;
    const ctx = c?.getContext("2d");
    if (!c || !ctx || !land || size.w === 0) return;
    const scale = Math.min(3, (window.devicePixelRatio || 1) * zoom);
    c.width = Math.round(size.w * scale);
    c.height = Math.round(size.h * scale);
    ctx.setTransform(scale, 0, 0, scale, 0, 0);
    ctx.clearRect(0, 0, size.w, size.h);

    const r = Math.max(0.8, (size.w / 360) * 0.52);
    const groups: Record<ColorKey, number[]> = { cheap: [], mid: [], dear: [], none: [], picked: [], hover: [] };
    for (let i = 0; i < land.dots.length; i += 3) {
      const lat = land.dots[i]! / 10, lon = land.dots[i + 1]! / 10;
      if (lat < LAT_BOTTOM) continue;
      const code = land.codes[land.dots[i + 2]!] ?? "";
      const p = prices[code];
      const key: ColorKey =
        code && code === selected ? "picked"
          : code && code === hover?.code ? "hover"
          : p === undefined ? "none" : p <= bands.a ? "cheap" : p <= bands.b ? "mid" : "dear";
      groups[key].push(px(lon) * size.w, py(lat) * size.h);
    }
    for (const key of Object.keys(groups) as ColorKey[]) {
      const g = groups[key];
      ctx.beginPath();
      for (let i = 0; i < g.length; i += 2) {
        ctx.moveTo(g[i]! + r, g[i + 1]!);
        ctx.arc(g[i]!, g[i + 1]!, r, 0, Math.PI * 2);
      }
      ctx.fillStyle = COLORS[key];
      ctx.fill();
    }
  }, [land, prices, bands, selected, hover?.code, size, zoom, COLORS]);

  function countryAt(e: React.PointerEvent): { code: string; x: number; y: number } | null {
    const c = canvasRef.current;
    if (!c || !land) return null;
    const rect = c.getBoundingClientRect();
    const u = (e.clientX - rect.left) / rect.width, v = (e.clientY - rect.top) / rect.height;
    const aspect = rect.width / rect.height;
    let best = -1, bestD = Infinity;
    for (let i = 0; i < land.dots.length; i += 3) {
      const dx = px(land.dots[i + 1]! / 10) - u, dy = (py(land.dots[i]! / 10) - v) / aspect;
      const d = dx * dx + dy * dy;
      if (d < bestD) { bestD = d; best = i; }
    }
    if (best < 0 || Math.sqrt(bestD) > 2.2 / 360) return null;
    const code = land.codes[land.dots[best + 2]!];
    const hostEl = c.parentElement!.parentElement!;
    const host = hostEl.getBoundingClientRect();
    // the page is drawn zoomed out, so turn screen pixels back into layout pixels
    const k = hostEl.offsetWidth > 0 ? host.width / hostEl.offsetWidth : 1;
    return code ? { code, x: (e.clientX - host.left) / k, y: (e.clientY - host.top) / k } : null;
  }

  const pin = selected ? CENTROIDS[selected] : undefined;
  const pinX = pin ? px(pin[1]) * 100 : 50, pinY = pin ? py(pin[0]) * 100 : 50;
  const pinOnMap = pin && pin[0] > LAT_BOTTOM && pin[0] < LAT_TOP;
  const transform = zoom > 1
    ? { transformOrigin: `${pinX}% ${pinY}%`, transform: `translate(${50 - pinX}%, ${50 - pinY}%) scale(${zoom})` }
    : undefined;

  return (
    <div className={`map map-${tone === "night" ? "light" : tone}${bare ? " map-bare" : ""}`}>
      <div className="map-view">
        <div className="map-layer" style={transform}>
          <canvas
            ref={canvasRef}
            className="map-canvas"
            role="img"
            aria-label="World map coloured by the price of data in each country"
            onPointerMove={(e) => setHover(countryAt(e))}
            onPointerLeave={() => setHover(null)}
            onClick={(e) => {
              const hit = countryAt(e as unknown as React.PointerEvent);
              if (hit) onSelect(hit.code);
            }}
          />
          {pinOnMap && (
            <span className="map-pin" style={{ left: `${pinX}%`, top: `${pinY}%`, ["--z" as string]: String(1 / zoom) }}>
              <i />
            </span>
          )}
        </div>
      </div>

      {hover && (
        <span className="map-tip" style={{ left: hover.x, top: hover.y }}>
          <strong>{countryName(hover.code, words.lang)}</strong>
          {prices[hover.code] !== undefined ? `$${prices[hover.code]!.toFixed(2)} ${words.perGb}` : words.none}
        </span>
      )}

      <div className="map-foot">
        <ul className="map-key" aria-label="Map colours">
          <li><i style={{ background: COLORS.cheap }} />{words.cheap}</li>
          <li><i style={{ background: COLORS.mid }} />{words.mid}</li>
          <li><i style={{ background: COLORS.dear }} />{words.dear}</li>
          <li><i style={{ background: COLORS.none }} />{words.none}</li>
        </ul>
        {children}
        {!bare && <div className="map-zoom" role="group" aria-label="Zoom">
          <button onClick={() => setZoom((z) => (z >= 2.6 ? 2.6 : z === 1 ? 1.8 : 2.6))} disabled={zoom >= 2.6} aria-label="Zoom in">+</button>
          <button onClick={() => setZoom((z) => (z <= 1 ? 1 : z > 2 ? 1.8 : 1))} disabled={zoom <= 1} aria-label="Zoom out">−</button>
        </div>}
      </div>
    </div>
  );
}
