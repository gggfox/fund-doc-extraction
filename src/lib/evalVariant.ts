import { ALL_VARIANTS, type FormVariant } from "./lpaVariant";
import type { CaseResult } from "./evalRun";
import { EMPTY_SCORE, scoreMetrics, sumScores, type LabelScore, type ScoreMetrics } from "./evalScore";

export type VariantPair = { expected: FormVariant; predicted: FormVariant };
export type VariantCell = VariantPair & { count: number };

export const VARIANT_CELLS = ALL_VARIANTS.length * ALL_VARIANTS.length;

export function buildVariantConfusion(pairs: VariantPair[]): VariantCell[] {
  return ALL_VARIANTS.flatMap((expected) =>
    ALL_VARIANTS.map((predicted) => ({
      expected,
      predicted,
      count: pairs.filter((p) => p.expected === expected && p.predicted === predicted).length,
    })),
  );
}

export function variantAccuracy(cells: VariantCell[]): number | null {
  const all = cells.reduce((n, c) => n + c.count, 0);
  if (all === 0) return null;
  return cells.filter((c) => c.expected === c.predicted).reduce((n, c) => n + c.count, 0) / all;
}

export function variantCount(cells: VariantCell[], expected: FormVariant, predicted: FormVariant): number {
  return cells.find((c) => c.expected === expected && c.predicted === predicted)?.count ?? 0;
}

export type VariantRow = LabelScore & ScoreMetrics & { variant: FormVariant; cases: number };
export type VariantReport = { confusion: VariantCell[]; perVariant: VariantRow[] };

export function buildVariantReport(results: CaseResult[]): VariantReport {
  const pairs = results.flatMap((r) => (r.expectedVariant ? [{ expected: r.expectedVariant, predicted: r.predictedVariant ?? "unknown" }] : []));
  const perVariant = ALL_VARIANTS.map((variant) => {
    const own = results.filter((r) => r.expectedVariant === variant);
    const score = own.length === 0 ? EMPTY_SCORE : sumScores(own.map((r) => r.total));
    return { variant, cases: own.length, ...score, ...scoreMetrics(score) };
  });
  return { confusion: buildVariantConfusion(pairs), perVariant };
}
