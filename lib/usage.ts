// A small daily record of how much data money a wallet has used, so the
// dashboard can chart it. The supplier only gives a running total.

export interface UsagePoint {
  /** YYYY-MM-DD (UTC) */
  d: string;
  /** Running total used at the last look that day, in supplier dollars. */
  used: number;
}

const KEEP_DAYS = 60;

export function recordUsage(points: UsagePoint[], day: string, used: number): UsagePoint[] {
  const out = points.filter((p) => p.d !== day);
  out.push({ d: day, used });
  out.sort((a, b) => a.d.localeCompare(b.d));
  return out.slice(-KEEP_DAYS);
}

/** Per-day spend from running totals. The first known day has no "before", so it counts from zero. */
export function dailyUse(points: UsagePoint[]): { d: string; usd: number }[] {
  return points.map((p, i) => ({ d: p.d, usd: Math.max(0, +(p.used - (i === 0 ? 0 : points[i - 1]!.used)).toFixed(2)) }));
}
