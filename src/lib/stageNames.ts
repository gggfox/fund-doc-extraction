export const STAGES = [
  "ingest",
  "scan",
  "parse",
  "classify",
  "evidence",
  "extract",
  "verify",
  "review",
  "store",
  "evaluate",
] as const;
export type Stage = (typeof STAGES)[number];
