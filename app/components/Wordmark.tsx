// The Vado wordmark. Custom-drawn letters at one stroke weight; the O is a SIM card.
export function Wordmark({ color = "currentColor", simColor, title = "Vado" }: {
  color?: string;
  simColor?: string;
  title?: string;
}) {
  const S = 30;
  const v = 17, a = 162, d = 394, o = 604;
  const r = 48, c = 54, W = 170, Y = 115;
  const sim =
    `M ${o + r},${Y} L ${o + W - c},${Y} L ${o + W},${Y + c} L ${o + W},${Y + W - r} ` +
    `A ${r} ${r} 0 0 1 ${o + W - r},${Y + W} L ${o + r},${Y + W} A ${r} ${r} 0 0 1 ${o},${Y + W - r} ` +
    `L ${o},${Y + r} A ${r} ${r} 0 0 1 ${o + r},${Y} Z`;
  return (
    <svg viewBox="0 100 789 200" role="img" aria-label={title} className="wordmark">
      <defs>
        <clipPath id="vado-clip"><rect x="-50" y="100" width="900" height="200" /></clipPath>
      </defs>
      <g clipPath="url(#vado-clip)" fill="none" stroke={color} strokeWidth={S} strokeLinejoin="round">
        <path d={`M ${v - 9.2},80 L ${v + 85},285 L ${v + 179.2},80`} />
        <path d={`M ${a - 9.2},320 L ${a + 85},115 L ${a + 179.2},320`} />
        <path d={`M ${d},115 L ${d},285 L ${d + 55},285 A 85 85 0 0 0 ${d + 55},115 Z`} />
      </g>
      <path d={sim} fill="none" stroke={simColor ?? color} strokeWidth={S} strokeLinejoin="round" />
    </svg>
  );
}
