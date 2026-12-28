import type { Bbox, Evidence, EvidenceBox } from "./types";

export type EvidenceTarget =
  | { kind: "none" }
  | { kind: "missing_page"; page: number }
  | { kind: "box"; page: number; box: Bbox }
  | { kind: "quote"; page: number; quote: string };

export function evidenceTarget(evidence: Evidence | null, box: EvidenceBox | null, pageCount: number): EvidenceTarget {
  if (!evidence) return { kind: "none" };
  const page = box?.page ?? evidence.page;
  if (page < 1 || page > pageCount) return { kind: "missing_page", page };
  return box ? { kind: "box", page, box } : { kind: "quote", page, quote: evidence.quote };
}
