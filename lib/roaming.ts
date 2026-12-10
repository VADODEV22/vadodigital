// What a carrier day pass would have cost on the days an eSIM was used, against
// what Vado charged. AT&T International Day Pass and Verizon TravelPass are both $12 a day.
export const DAY_PASS_USD = 12;

export function roamingNumbers(days: { d: string; usd: number }[]) {
  const used = days.filter((x) => x.usd >= 0.01);
  const vado = used.reduce((t, x) => t + x.usd, 0);
  const roaming = used.length * DAY_PASS_USD;
  return { days: used.length, vado, roaming, saved: Math.max(0, roaming - vado) };
}
