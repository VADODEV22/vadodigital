"use client";

import { useEffect, useRef } from "react";

// [lat, lon]
const CITIES: [number, number][] = [
  [6.5, 3.4], [51.5, -0.1], [40.7, -74], [-23.5, -46.6], [25.2, 55.3], [19.1, 72.9], [1.3, 103.8],
  [35.7, 139.7], [-33.9, 151.2], [-26.2, 28], [-1.3, 36.8], [30, 31.2], [48.9, 2.4], [41, 29],
  [55.8, 37.6], [43.7, -79.4], [34.1, -118.2], [19.4, -99.1], [-34.6, -58.4], [13.8, 100.5],
  [37.6, 127], [22.3, 114.2], [-6.2, 106.8], [5.6, -0.2], [38.7, -9.1], [21.3, -157.9],
];
// pairs of city indexes
const ROUTES: [number, number][] = [
  [0, 1], [0, 4], [0, 9], [0, 3], [23, 24], [1, 2], [1, 12], [1, 4], [12, 13], [13, 14], [11, 4], [10, 4], [9, 10],
  [4, 5], [5, 6], [6, 7], [6, 8], [6, 22], [19, 21], [21, 7], [20, 7], [7, 16], [16, 17], [2, 15], [2, 16],
  [2, 3], [3, 18], [17, 18], [24, 2], [14, 20], [25, 16], [25, 7], [8, 22], [11, 13], [5, 19],
];

const PAPER = "242,241,236";
const INDIGO_LIGHT = "163,186,254";
const INDIGO_BRIGHT = "91,119,252";

type Vec = [number, number, number];

function vec(lat: number, lon: number): Vec {
  const p = (lat * Math.PI) / 180, l = (lon * Math.PI) / 180;
  return [Math.cos(p) * Math.sin(l), Math.sin(p), Math.cos(p) * Math.cos(l)];
}

interface GlobeProps {
  /** hero: big, cropped by the page edge, always turning. stage: centred, turns to face `focus`. */
  mode?: "hero" | "stage";
  /** [lat, lon] to turn towards and mark with a pin. */
  focus?: [number, number] | null;
}

export function Globe({ mode = "hero", focus = null }: GlobeProps) {
  const ref = useRef<HTMLCanvasElement>(null);
  const focusRef = useRef(focus);
  focusRef.current = focus;

  useEffect(() => {
    const canvas = ref.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;

    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const cities = CITIES.map(([a, b]) => vec(a, b));
    // each route: sampled great-circle points lifted off the surface
    const routes = ROUTES.map(([i, j], n) => {
      const a = cities[i]!, b = cities[j]!;
      const om = Math.acos(Math.max(-1, Math.min(1, a[0] * b[0] + a[1] * b[1] + a[2] * b[2])));
      const lift = 0.05 + 0.2 * (om / Math.PI);
      const pts: Vec[] = [];
      const N = 40;
      for (let k = 0; k <= N; k++) {
        const t = k / N;
        const s1 = Math.sin((1 - t) * om) / Math.sin(om), s2 = Math.sin(t * om) / Math.sin(om);
        const h = 1 + lift * Math.sin(Math.PI * t);
        pts.push([(s1 * a[0] + s2 * b[0]) * h, (s1 * a[1] + s2 * b[1]) * h, (s1 * a[2] + s2 * b[2]) * h]);
      }
      return { pts, speed: 0.11 + ((n * 37) % 10) / 90, offset: ((n * 61) % 100) / 100, to: j };
    });

    let land = new Float32Array(0);
    let w = 0, h = 0, dpr = 1, raf = 0, visible = true;
    let yaw = -0.2, vel = 0, dragging = false, lastX = 0;
    let tilt = 0.4;
    let seenFocus: string | null = null;
    const t0 = performance.now();
    let last = t0;

    fetch("/land.json")
      .then((r) => r.json())
      .then((data: { dots: number[] }) => {
        // dots come as [lat*10, lon*10, countryIndex, ...]
        const flat = data.dots;
        const out = new Float32Array(flat.length);
        for (let i = 0, o = 0; i < flat.length; i += 3, o += 3) {
          const v = vec(flat[i]! / 10, flat[i + 1]! / 10);
          out[o] = v[0]; out[o + 1] = v[1]; out[o + 2] = v[2];
        }
        land = out;
        if (reduce) draw(performance.now());
      })
      .catch(() => {});

    function resize() {
      const r = canvas!.getBoundingClientRect();
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      w = Math.max(1, Math.round(r.width)); h = Math.max(1, Math.round(r.height));
      canvas!.width = w * dpr; canvas!.height = h * dpr;
      if (reduce) draw(performance.now());
    }

    function draw(now: number) {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      const time = (now - t0) / 1000;
      const f = focusRef.current;
      const fKey = f ? `${f[0]},${f[1]}` : null;
      if (f && !dragging) {
        // turn the short way round to face the chosen place
        let target = (-f[1] * Math.PI) / 180;
        while (target - yaw > Math.PI) target -= Math.PI * 2;
        while (target - yaw < -Math.PI) target += Math.PI * 2;
        const tiltTo = Math.max(-0.45, Math.min(0.75, ((f[0] * Math.PI) / 180) * 0.75));
        const k = reduce || seenFocus === null ? 1 : Math.min(1, dt * 2.6);
        yaw += (target - yaw) * k;
        tilt += (tiltTo - tilt) * k;
        if (!reduce) yaw += Math.sin(time * 0.35) * 0.0006; // a breath of movement once it has settled
      } else if (!reduce && !dragging) {
        yaw += (0.075 + vel) * dt * (visible ? 1 : 0);
      }
      seenFocus = fKey;
      vel *= 0.94;
      const ct = Math.cos(tilt), st = Math.sin(tilt);
      const intro = reduce ? 1 : Math.min(1, time / 1.6);
      const ease = 1 - Math.pow(1 - intro, 3);
      const arcsIn = reduce ? 1 : Math.max(0, Math.min(1, (time - 0.9) / 1.4));

      // where the globe sits: big and cropped by the bottom edge
      const wide = w >= 900;
      const stage = mode === "stage";
      const R = (stage
        ? (w < 700 ? Math.min(w * 0.4, h * 0.27) : Math.min(w * 0.4, h * 0.36))
        : wide ? Math.min(h * 0.58, w * 0.29) : Math.min(w * 0.5, h * 0.66)) * (0.95 + 0.05 * ease);
      const cx = stage ? w / 2 : wide ? w * 0.74 : w / 2;
      const cy = stage ? h * (w < 700 ? 0.36 : 0.47) : wide ? h * 0.56 + R * 0.12 : h * 0.4 + R * 0.5;

      const cy_ = Math.cos(yaw), sy_ = Math.sin(yaw);
      const rot = (x: number, y: number, z: number): Vec => {
        const x1 = x * cy_ + z * sy_, z1 = -x * sy_ + z * cy_;
        return [x1, y * ct - z1 * st, y * st + z1 * ct];
      };

      ctx!.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx!.clearRect(0, 0, w, h);
      ctx!.globalAlpha = ease;

      // atmosphere
      const glow = ctx!.createRadialGradient(cx - R * 0.12, cy - R * 0.16, R * 0.86, cx, cy, R * 1.55);
      glow.addColorStop(0, `rgba(${INDIGO_BRIGHT},0.55)`);
      glow.addColorStop(0.35, `rgba(${INDIGO_BRIGHT},0.16)`);
      glow.addColorStop(1, `rgba(${INDIGO_BRIGHT},0)`);
      ctx!.fillStyle = glow;
      ctx!.beginPath(); ctx!.arc(cx, cy, R * 1.6, 0, Math.PI * 2); ctx!.fill();

      // the sphere
      const body = ctx!.createRadialGradient(cx - R * 0.4, cy - R * 0.5, R * 0.05, cx, cy, R);
      body.addColorStop(0, "#35332f");
      body.addColorStop(0.55, "#1c1b19");
      body.addColorStop(1, "#0f0f0e");
      ctx!.fillStyle = body;
      ctx!.beginPath(); ctx!.arc(cx, cy, R, 0, Math.PI * 2); ctx!.fill();
      const rim = ctx!.createRadialGradient(cx, cy, R * 0.78, cx, cy, R);
      rim.addColorStop(0, `rgba(${INDIGO_LIGHT},0)`);
      rim.addColorStop(1, `rgba(${INDIGO_LIGHT},0.34)`);
      ctx!.fillStyle = rim;
      ctx!.beginPath(); ctx!.arc(cx, cy, R, 0, Math.PI * 2); ctx!.fill();

      // land, drawn in four brightness bands
      const base = Math.max(0.9, R * 0.0052);
      for (let band = 0; band < 4; band++) {
        const lo = band / 4, hi = (band + 1) / 4;
        ctx!.beginPath();
        for (let i = 0; i < land.length; i += 3) {
          const p = rot(land[i]!, land[i + 1]!, land[i + 2]!);
          if (p[2] <= lo || p[2] > hi || p[2] < 0.02) continue;
          const sx = cx + R * p[0], sy = cy - R * p[1];
          if (sy > h + 4 || sx < -4 || sx > w + 4) continue;
          const r = base * (0.55 + 0.6 * p[2]);
          ctx!.moveTo(sx + r, sy);
          ctx!.arc(sx, sy, r, 0, Math.PI * 2);
        }
        ctx!.fillStyle = `rgba(${PAPER},${0.2 + 0.7 * hi})`;
        ctx!.fill();
      }

      if (arcsIn > 0) {
        ctx!.lineCap = "round";
        ctx!.lineJoin = "round";
        const lw = Math.max(1, R * 0.0032);
        for (const route of routes) {
          const P = route.pts.map((q) => rot(q[0], q[1], q[2]));
          const X = (p: Vec) => cx + R * p[0], Y = (p: Vec) => cy - R * p[1];
          const shown = Math.floor(arcsIn * (P.length - 1));

          // the route itself, faint
          ctx!.beginPath();
          let open = false;
          for (let k = 0; k <= shown; k++) {
            const p = P[k]!;
            if (p[2] > 0) {
              if (open) ctx!.lineTo(X(p), Y(p)); else { ctx!.moveTo(X(p), Y(p)); open = true; }
            } else open = false;
          }
          ctx!.strokeStyle = `rgba(${INDIGO_LIGHT},0.26)`;
          ctx!.lineWidth = lw;
          ctx!.stroke();

          if (arcsIn < 1) continue;
          // a pulse of light travelling along it
          const ph = reduce ? 0.6 : (time * route.speed + route.offset) % 1.5;
          if (ph <= 1) {
            const head = ph * (P.length - 1);
            const tail = 9;
            for (let k = Math.max(0, Math.floor(head - tail)); k < head; k++) {
              const a = P[k]!, b = P[Math.min(P.length - 1, k + 1)]!;
              if (a[2] <= 0 || b[2] <= 0) continue;
              const f = 1 - (head - k) / tail;
              ctx!.beginPath(); ctx!.moveTo(X(a), Y(a)); ctx!.lineTo(X(b), Y(b));
              ctx!.strokeStyle = `rgba(${PAPER},${0.15 + 0.85 * f})`;
              ctx!.lineWidth = lw * (1 + 2.2 * f);
              ctx!.stroke();
            }
            const hp = P[Math.min(P.length - 1, Math.round(head))]!;
            if (hp[2] > 0) {
              const g = ctx!.createRadialGradient(X(hp), Y(hp), 0, X(hp), Y(hp), lw * 9);
              g.addColorStop(0, `rgba(${PAPER},0.9)`);
              g.addColorStop(0.3, `rgba(${INDIGO_LIGHT},0.5)`);
              g.addColorStop(1, `rgba(${INDIGO_BRIGHT},0)`);
              ctx!.fillStyle = g;
              ctx!.beginPath(); ctx!.arc(X(hp), Y(hp), lw * 9, 0, Math.PI * 2); ctx!.fill();
            }
          } else {
            // arrival ring at the destination
            const c = cities[route.to]!;
            const p = rot(c[0], c[1], c[2]);
            if (p[2] > 0) {
              const f = (ph - 1) / 0.5;
              ctx!.beginPath();
              ctx!.arc(cx + R * p[0], cy - R * p[1], lw * (3 + 14 * f), 0, Math.PI * 2);
              ctx!.strokeStyle = `rgba(${INDIGO_LIGHT},${0.7 * (1 - f)})`;
              ctx!.lineWidth = lw;
              ctx!.stroke();
            }
          }
        }

        // cities
        for (const c of cities) {
          const p = rot(c[0], c[1], c[2]);
          if (p[2] <= 0.02) continue;
          const sx = cx + R * p[0], sy = cy - R * p[1];
          ctx!.fillStyle = `rgba(${INDIGO_BRIGHT},${0.35 * arcsIn})`;
          ctx!.beginPath(); ctx!.arc(sx, sy, lw * 4.2, 0, Math.PI * 2); ctx!.fill();
          ctx!.fillStyle = `rgba(${PAPER},${arcsIn})`;
          ctx!.beginPath(); ctx!.arc(sx, sy, lw * 1.7, 0, Math.PI * 2); ctx!.fill();
        }
      }
      // the pin on the chosen place
      if (f) {
        const v = vec(f[0], f[1]);
        const p = rot(v[0], v[1], v[2]);
        if (p[2] > 0) {
          const sx = cx + R * p[0], sy = cy - R * p[1];
          const u = Math.max(2, R * 0.012);
          for (let ring = 0; ring < 2; ring++) {
            const ph = reduce ? 0.4 + ring * 0.3 : (time * 0.6 + ring * 0.5) % 1;
            ctx!.beginPath();
            ctx!.arc(sx, sy, u * (2 + 9 * ph), 0, Math.PI * 2);
            ctx!.strokeStyle = `rgba(${INDIGO_LIGHT},${0.8 * (1 - ph)})`;
            ctx!.lineWidth = Math.max(1, u * 0.45);
            ctx!.stroke();
          }
          const g = ctx!.createRadialGradient(sx, sy, 0, sx, sy, u * 7);
          g.addColorStop(0, `rgba(${INDIGO_BRIGHT},0.95)`);
          g.addColorStop(1, `rgba(${INDIGO_BRIGHT},0)`);
          ctx!.fillStyle = g;
          ctx!.beginPath(); ctx!.arc(sx, sy, u * 7, 0, Math.PI * 2); ctx!.fill();
          ctx!.fillStyle = `rgb(${PAPER})`;
          ctx!.beginPath(); ctx!.arc(sx, sy, u * 1.5, 0, Math.PI * 2); ctx!.fill();
        }
      }
      ctx!.globalAlpha = 1;
    }

    function frame(now: number) {
      draw(now);
      raf = requestAnimationFrame(frame);
    }

    const ro = new ResizeObserver(resize);
    ro.observe(canvas);
    resize();

    const io = new IntersectionObserver(([e]) => {
      visible = Boolean(e?.isIntersecting);
      if (reduce) return;
      cancelAnimationFrame(raf);
      if (visible) { last = performance.now(); raf = requestAnimationFrame(frame); }
    });
    io.observe(canvas);

    const down = (e: PointerEvent) => { dragging = true; lastX = e.clientX; canvas.setPointerCapture(e.pointerId); };
    const move = (e: PointerEvent) => {
      if (!dragging) return;
      const dx = e.clientX - lastX; lastX = e.clientX;
      yaw += dx * 0.005; vel = dx * 0.3;
      if (reduce) draw(performance.now());
    };
    const up = () => { dragging = false; };
    canvas.addEventListener("pointerdown", down);
    canvas.addEventListener("pointermove", move);
    canvas.addEventListener("pointerup", up);
    canvas.addEventListener("pointercancel", up);

    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect(); io.disconnect();
      canvas.removeEventListener("pointerdown", down);
      canvas.removeEventListener("pointermove", move);
      canvas.removeEventListener("pointerup", up);
      canvas.removeEventListener("pointercancel", up);
    };
  }, [mode]);

  return <canvas ref={ref} className="globe" aria-hidden="true" />;
}
