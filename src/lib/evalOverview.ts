import { confusionAccuracy, type ConfusionCell } from "./evalConfusion";
import type { FieldRow } from "./evalReport";
import { variantAccuracy, type VariantCell } from "./evalVariant";
import type { StoredModelSet } from "./modelConfig";
import type { ScoreMetrics, LabelScore } from "./evalScore";

export type OverviewRun<Id extends string = string> = {
  _id: Id;
  startedAt: number;
  gitSha: string;
  layer: "ci" | "local";
  mode: "recorded" | "live";
  promptVersion: string;
  schemaVersions: Record<string, number>;
  models?: StoredModelSet | undefined;
  perField: FieldRow[];
  total: LabelScore & ScoreMetrics;
  costUsd: number | null;
  costUnknownCases?: number | undefined;
  avgLatencyMs: number;
  maxLatencyMs: number;
  gate: { passed: boolean; problems: string[] };
  confusion?: ConfusionCell[] | undefined;
  variantConfusion?: VariantCell[] | undefined;
};

export type FieldView = FieldRow & { wrong: number };

export type TrendPoint = { runId: string; startedAt: number; gitSha: string; precision: number | null; recall: number | null; costUsd: number | null; costUnknownCases: number };

export type EvalOverview = {
  runId: string;
  startedAt: number;
  gitSha: string;
  layer: "ci" | "local";
  mode: "recorded" | "live";
  promptVersion: string;
  schemaVersions: Record<string, number>;
  models: StoredModelSet | null;
  gate: { passed: boolean; problems: string[] };
  precision: number | null;
  recall: number | null;
  accuracy: number | null;
  previousPrecision: number | null;
  costUsd: number | null;
  costUnknownCases: number;
  avgLatencyMs: number;
  maxLatencyMs: number;
  labels: number;
  fields: FieldView[];
  confusion: { cells: ConfusionCell[]; accuracy: number | null } | null;
  variants: { cells: VariantCell[]; accuracy: number | null } | null;
  trend: TrendPoint[];
};

export const wrongCount = (f: Pick<LabelScore, "predicted" | "correct">): number => Math.max(0, f.predicted - f.correct);

export function fieldViews(fields: FieldRow[]): FieldView[] {
  return fields
    .map((f) => ({ ...f, wrong: wrongCount(f) }))
    .sort((a, b) => b.wrong - a.wrong || a.path.localeCompare(b.path));
}

const point = (r: OverviewRun): TrendPoint => ({
  runId: r._id,
  startedAt: r.startedAt,
  gitSha: r.gitSha,
  precision: r.total.precision,
  recall: r.total.recall,
  costUsd: r.costUsd,
  costUnknownCases: r.costUnknownCases ?? 0,
});

export function buildOverview(latest: OverviewRun, sameKindNewestFirst: OverviewRun[], maxTrend: number): EvalOverview {
  const recent = sameKindNewestFirst.slice(0, maxTrend);
  const previous = sameKindNewestFirst.find((r) => r._id !== latest._id && r.startedAt <= latest.startedAt);
  return {
    runId: latest._id,
    startedAt: latest.startedAt,
    gitSha: latest.gitSha,
    layer: latest.layer,
    mode: latest.mode,
    promptVersion: latest.promptVersion,
    schemaVersions: latest.schemaVersions,
    models: latest.models ?? null,
    gate: latest.gate,
    precision: latest.total.precision,
    recall: latest.total.recall,
    accuracy: latest.total.accuracy,
    previousPrecision: previous?.total.precision ?? null,
    costUsd: latest.costUsd,
    costUnknownCases: latest.costUnknownCases ?? 0,
    avgLatencyMs: latest.avgLatencyMs,
    maxLatencyMs: latest.maxLatencyMs,
    labels: latest.total.labels,
    fields: fieldViews(latest.perField),
    confusion: latest.confusion && latest.confusion.length > 0 ? { cells: latest.confusion, accuracy: confusionAccuracy(latest.confusion) } : null,
    variants: latest.variantConfusion && latest.variantConfusion.length > 0 ? { cells: latest.variantConfusion, accuracy: variantAccuracy(latest.variantConfusion) } : null,
    trend: recent.map(point).reverse(),
  };
}
