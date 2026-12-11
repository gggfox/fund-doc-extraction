import { confusionAccuracy, type ConfusionCell } from "./evalConfusion";
import { stepModelKey, type StoredModelSet } from "./modelConfig";

export type ModelRun<Id extends string = string> = {
  _id: Id;
  startedAt: number;
  layer: "ci" | "local";
  mode: "recorded" | "live";
  models?: StoredModelSet | undefined;
  total: { precision: number | null; recall: number | null };
  costUsd: number | null;
  costUnknownCases?: number | undefined;
  avgLatencyMs: number;
  confusion?: ConfusionCell[] | undefined;
};

export type ModelCompareRow = {
  key: string;
  modelKey: string;
  runId: string;
  startedAt: number;
  layer: "ci" | "local";
  mode: "recorded" | "live";
  models: StoredModelSet | null;
  runs: number;
  precision: number | null;
  recall: number | null;
  classifyAccuracy: number | null;
  costUsd: number | null;
  costUnknownCases: number;
  avgLatencyMs: number;
};

const rowOf = (key: string, modelKey: string, r: ModelRun): ModelCompareRow => ({
  key,
  modelKey,
  runId: r._id,
  startedAt: r.startedAt,
  layer: r.layer,
  mode: r.mode,
  models: r.models ?? null,
  runs: 1,
  precision: r.total.precision,
  recall: r.total.recall,
  classifyAccuracy: r.confusion && r.confusion.length > 0 ? confusionAccuracy(r.confusion) : null,
  costUsd: r.costUsd,
  costUnknownCases: r.costUnknownCases ?? 0,
  avgLatencyMs: r.avgLatencyMs,
});

export function compareModels(runsNewestFirst: readonly ModelRun[], maxRows: number): ModelCompareRow[] {
  const rows = new Map<string, ModelCompareRow>();
  for (const r of runsNewestFirst) {
    const modelKey = r.models ? stepModelKey(r.models) : "";
    const key = `${r.layer}/${r.mode}/${modelKey}`;
    const seen = rows.get(key);
    if (seen) seen.runs += 1;
    else if (rows.size < maxRows) rows.set(key, rowOf(key, modelKey, r));
  }
  return [...rows.values()];
}

export const modelSetCount = (rows: readonly ModelCompareRow[]): number => new Set(rows.map((r) => r.modelKey)).size;
