const LABELS: Record<string, string> = {
  uploaded: "Uploaded",
  scanning: "Scanning",
  scan_hold: "Scan on hold",
  quarantined: "Quarantined",
  parsing: "Parsing",
  classifying: "Classifying",
  extracting: "Extracting",
  verifying: "Verifying",
  approved: "Approved",
  rejected: "Rejected",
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
