import { CONFIG } from "../config";
import type { CostRollup, RollupRow } from "./costRollup";

export function costText(row: Pick<RollupRow, "runs" | "costUsd" | "costUnknownRuns">): string {
  if (row.runs > 0 && row.costUnknownRuns >= row.runs) return "unknown";
  const sum = `$${row.costUsd.toFixed(4)}`;
  return row.costUnknownRuns > 0 ? `${sum}+ (${row.costUnknownRuns} unknown)` : sum;
}

export function rollupTotals(rows: RollupRow[]): RollupRow {
  const total: RollupRow = {
    key: "total",
    runs: 0,
    promptTokens: 0,
    completionTokens: 0,
    cachedTokens: 0,
    costUsd: 0,
    costUnknownRuns: 0,
    latencyRuns: 0,
    avgLatencyMs: null,
  };
  let latencyTotalMs = 0;
  for (const r of rows) {
    total.runs += r.runs;
    total.promptTokens += r.promptTokens;
    total.completionTokens += r.completionTokens;
    total.cachedTokens += r.cachedTokens;
    total.costUsd += r.costUsd;
    total.costUnknownRuns += r.costUnknownRuns;
    total.latencyRuns += r.latencyRuns;
    latencyTotalMs += (r.avgLatencyMs ?? 0) * r.latencyRuns;
  }
  total.avgLatencyMs = total.latencyRuns === 0 ? null : latencyTotalMs / total.latencyRuns;
  return total;
}

export type RollupView = { kind: "empty" } | { kind: "ready"; total: RollupRow; days: number; limited: boolean };

export function rollupView(rollup: CostRollup): RollupView {
  const total = rollupTotals(rollup.byDay);
  if (total.runs === 0) return { kind: "empty" };
  return { kind: "ready", total, days: CONFIG.limits.costRollupDays, limited: total.runs >= CONFIG.limits.costRollupRuns };
}
