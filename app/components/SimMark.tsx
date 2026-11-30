// The Vado logo: a SIM card outline. Used alone, with no wordmark.
export function SimMark({ size = 32, title = "Vado" }: { size?: number; title?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 100 100" role="img" aria-label={title} className="simmark">
      <path
        d="M 35,12 L 62,12 L 88,38 L 88,65 A 23 23 0 0 1 65,88 L 35,88 A 23 23 0 0 1 12,65 L 12,35 A 23 23 0 0 1 35,12 Z"
        fill="none"
        stroke="currentColor"
        strokeWidth="13"
        strokeLinejoin="round"
      />
    </svg>
  );
}
