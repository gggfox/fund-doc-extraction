export function formatTime(ms: number): string {
  return new Date(ms).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
}

export function formatConfidence(c: number): string {
  return `${Math.round(c * 100)}%`;
}
