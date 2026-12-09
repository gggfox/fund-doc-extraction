export function formatPercent(n: number | null, fallback: string): string {
  return n === null ? fallback : `${Math.round(n * 1000) / 10}%`;
}
