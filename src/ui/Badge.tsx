const LABELS: Record<string, string> = {
  queued: "Queued",
  running: "Running",
  complete: "Complete",
  needs_review: "Needs review",
  failed: "Failed",
  found: "Found",
  not_found: "Not found",
  ambiguous: "Ambiguous",
};

export function Badge({ value }: { value: string }) {
  return <span className={`badge badge-${value}`}>{LABELS[value] ?? value}</span>;
}
