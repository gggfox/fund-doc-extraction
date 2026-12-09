export function barWidth(n: number | null): string {
  return `${Math.round(Math.min(1, Math.max(0, n ?? 0)) * 100)}%`;
}
