import { DOC_TYPES, type DocType } from "./types";

export type ConfusionCell = { expected: DocType; predicted: DocType; count: number };
export type ConfusionPair = { expected: DocType; predicted: DocType };

export const CONFUSION_CELLS = DOC_TYPES.length * DOC_TYPES.length;

export function buildConfusion(pairs: ConfusionPair[]): ConfusionCell[] {
  return DOC_TYPES.flatMap((expected) =>
    DOC_TYPES.map((predicted) => ({
      expected,
      predicted,
      count: pairs.filter((p) => p.expected === expected && p.predicted === predicted).length,
    })),
  );
}

export function confusionAccuracy(cells: ConfusionCell[]): number | null {
  const all = cells.reduce((n, c) => n + c.count, 0);
  if (all === 0) return null;
  return cells.filter((c) => c.expected === c.predicted).reduce((n, c) => n + c.count, 0) / all;
}

export type CellKind = "correct" | "wrong" | "none";

export function cellKind(c: { expected: string; predicted: string; count: number }): CellKind {
  if (c.count === 0) return "none";
  return c.expected === c.predicted ? "correct" : "wrong";
}

export function confusionCount(cells: ConfusionCell[], expected: DocType, predicted: DocType): number {
  return cells.find((c) => c.expected === expected && c.predicted === predicted)?.count ?? 0;
}

export type ClassifyStats = { documents: number; lowConfidence: number; lowConfidenceRate: number | null };

export function classifyStats(items: { lowConfidence: boolean }[]): ClassifyStats {
  const lowConfidence = items.filter((i) => i.lowConfidence).length;
  return { documents: items.length, lowConfidence, lowConfidenceRate: items.length === 0 ? null : lowConfidence / items.length };
}

export function classifyWideFields(
  classification: { doc_type: string; confidence: number } | null,
  issueCodes: string[],
): { doc_type: string | null; confidence: number | null; low_confidence: boolean } {
  return {
    doc_type: classification?.doc_type ?? null,
    confidence: classification?.confidence ?? null,
    low_confidence: issueCodes.includes("low_classify_confidence"),
  };
}
