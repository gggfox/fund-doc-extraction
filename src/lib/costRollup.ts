import { CONFIG } from "../config";

const DAY_MS = 86_400_000;

export type RollupRun = {
  _creationTime: number;
  docType: string;
  models: { classify: string; extract: string };
  usage: { promptTokens: number; completionTokens: number; cachedTokens: number; costUsd: number | null };
  latencyMs?: number;
};

export type RollupRow = {
  key: string;
  runs: number;
  promptTokens: number;
  completionTokens: number;
  cachedTokens: number;
  costUsd: number;
  costUnknownRuns: number;
  latencyRuns: number;
  avgLatencyMs: number | null;
};

export type CostRollup = { byDay: RollupRow[]; byDocType: RollupRow[]; byModel: RollupRow[] };

type Acc = RollupRow & { latencyTotalMs: number };

const empty = (key: string): Acc => ({
  key,
  runs: 0,
  promptTokens: 0,
  completionTokens: 0,
  cachedTokens: 0,
  costUsd: 0,
  costUnknownRuns: 0,
  latencyRuns: 0,
  avgLatencyMs: null,
  latencyTotalMs: 0,
});

function add(acc: Acc, run: RollupRun): void {
  acc.runs += 1;
  acc.promptTokens += run.usage.promptTokens;
  acc.completionTokens += run.usage.completionTokens;
  acc.cachedTokens += run.usage.cachedTokens;
  if (run.usage.costUsd === null) acc.costUnknownRuns += 1;
  else acc.costUsd += run.usage.costUsd;
  if (run.latencyMs !== undefined) {
    acc.latencyRuns += 1;
    acc.latencyTotalMs += run.latencyMs;
  }
}

function finish(rows: Map<string, Acc>): RollupRow[] {
  return [...rows.values()].map(({ latencyTotalMs, ...row }) => ({
    ...row,
    avgLatencyMs: row.latencyRuns === 0 ? null : latencyTotalMs / row.latencyRuns,
  }));
}

function group(runs: RollupRun[], keyOf: (r: RollupRun) => string): RollupRow[] {
  const rows = new Map<string, Acc>();
  for (const run of runs) {
    const key = keyOf(run);
    const acc = rows.get(key) ?? empty(key);
    add(acc, run);
    rows.set(key, acc);
  }
  return finish(rows);
}

export const modelKey = (m: RollupRun["models"]): string =>
  m.classify === m.extract ? m.extract : `${m.classify} + ${m.extract}`;

export function rollupCosts(runs: RollupRun[], opts: { nowMs: number; days: number }): CostRollup {
  const days = Math.min(Math.max(1, Math.floor(opts.days)), CONFIG.limits.costRollupDays);
  const since = opts.nowMs - days * DAY_MS;
  const inWindow = runs.filter((r) => r._creationTime >= since).slice(0, CONFIG.limits.costRollupRuns);
  const byDay = group(inWindow, (r) => new Date(r._creationTime).toISOString().slice(0, 10)).sort((a, b) =>
    b.key.localeCompare(a.key),
  );
  const byCost = (a: RollupRow, b: RollupRow) => b.costUsd - a.costUsd;
  return {
    byDay,
    byDocType: group(inWindow, (r) => r.docType).sort(byCost),
    byModel: group(inWindow, (r) => modelKey(r.models)).sort(byCost),
  };
}

export function cachedShare(u: { promptTokens: number; cachedTokens: number }): number | null {
  return u.promptTokens === 0 ? null : u.cachedTokens / u.promptTokens;
}

export function runStartMs(stepStartedAts: number[]): number | null {
  return stepStartedAts.length === 0 ? null : Math.min(...stepStartedAts);
}

export function runLatencyMs(stepStartedAts: number[], endMs: number): number | null {
  const start = runStartMs(stepStartedAts);
  return start === null ? null : Math.max(0, endMs - start);
}
