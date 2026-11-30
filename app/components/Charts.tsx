// Small hand-drawn charts for the dashboard. No chart library.

const money = (n: number) => `$${n.toFixed(2)}`;

/** Money spent on data per day, as bars. */
export function UsageBars({ days }: { days: { d: string; usd: number }[] }) {
  const last = days.slice(-14);
  if (last.length === 0) {
    return <p className="chart-empty">Your daily usage will chart here once your eSIM has been in use.</p>;
  }
  const max = Math.max(0.5, ...last.map((x) => x.usd));
  const W = 560, H = 190, base = 150, gap = 8;
  const plot = W - 70; // leave room on the right for the scale
  const bw = Math.min(64, (plot - gap * (last.length - 1)) / last.length);
  const total = last.reduce((s, x) => s + x.usd, 0);
  const label = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString(undefined, { day: "numeric", month: "short", timeZone: "UTC" });
  return (
    <figure className="chart">
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Data used per day. ${money(total)} over ${last.length} days.`}>
        {[0, 0.5, 1].map((f) => (
          <g key={f}>
            <line x1="0" x2={plot + 8} y1={base - f * 120} y2={base - f * 120} className="chart-grid" />
            <text x={W} y={base - f * 120 + 5} textAnchor="end" className="chart-axis">{money(max * f)}</text>
          </g>
        ))}
        {last.map((x, i) => {
          const h = Math.max(3, (x.usd / max) * 120);
          return (
            <rect key={x.d} x={i * (bw + gap)} y={base - h} width={bw} height={h} rx={Math.min(6, bw / 2)} className={i === last.length - 1 ? "chart-bar is-now" : "chart-bar"}>
              <title>{`${label(x.d)}: ${money(x.usd)}`}</title>
            </rect>
          );
        })}
        <text x="0" y={H - 12} className="chart-axis">{label(last[0]!.d)}</text>
        {last.length > 1 && (
          <text x={(last.length - 1) * (bw + gap) + bw} y={H - 12} textAnchor="end" className="chart-axis">{label(last[last.length - 1]!.d)}</text>
        )}
      </svg>
    </figure>
  );
}

/** How many GB an amount buys in a handful of countries. */
export function ReachBars({ items }: { items: { code: string; name: string; gb: number; picked: boolean }[] }) {
  if (items.length === 0) return <p className="chart-empty">Prices are loading.</p>;
  const max = Math.max(...items.map((i) => i.gb));
  return (
    <ul className="reach">
      {items.map((i) => (
        <li key={i.code} className={i.picked ? "is-picked" : ""}>
          <span className="reach-name">{i.name}</span>
          <span className="reach-bar" aria-hidden="true"><i style={{ width: `${Math.max(4, (i.gb / max) * 100)}%` }} /></span>
          <span className="reach-gb">{i.gb >= 10 ? i.gb.toFixed(0) : i.gb.toFixed(1)} GB</span>
        </li>
      ))}
    </ul>
  );
}
