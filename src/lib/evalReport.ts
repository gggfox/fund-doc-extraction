import { z } from "zod";
import { CONFIG } from "../config";
import { buildConfusion, classifyStats, confusionAccuracy, type ClassifyStats, type ConfusionCell } from "./evalConfusion";
import { buildVariantReport, variantAccuracy, type VariantReport } from "./evalVariant";
import type { CaseResult } from "./evalRun";
import { addScores, EMPTY_SCORE, scoreMetrics, sumScores, type LabelScore, type ScoreMetrics } from "./evalScore";
import { PROMPT_VERSIONS } from "./versions";

export type FieldRow = LabelScore & ScoreMetrics & { path: string };

export type CaseRow = {
  name: string;
  status: string;
  statusOk: boolean;
  issues: number;
  precision: number | null;
  recall: number | null;
  costUsd: number | null;
  promptTokens: number;
  completionTokens: number;
  latencyMs: number;
};

export type RunReport = {
  perField: FieldRow[];
  total: LabelScore & ScoreMetrics;
  cases: CaseRow[];
  costUsd: number | null;
  costUnknownCases: number;
  avgLatencyMs: number;
  maxLatencyMs: number;
  confusion: ConfusionCell[];
  classify: ClassifyStats;
  variants: VariantReport;
};

const row = (path: string, s: LabelScore): FieldRow => ({ path, ...s, ...scoreMetrics(s) });

export function sumCost(costs: (number | null)[]): { costUsd: number | null; costUnknownCases: number } {
  const known = costs.filter((c): c is number => c !== null);
  return { costUsd: known.length === 0 ? null : known.reduce((a, b) => a + b, 0), costUnknownCases: costs.length - known.length };
}

export function formatEvalCost(
  costUsd: number | null,
  unknownCases: number,
  unknownText: string,
  usd: (n: number) => string = (n) => "$" + n.toFixed(4),
): string {
  if (costUsd === null) return unknownText;
  const text = usd(costUsd);
  return unknownCases > 0 ? text + "+ (" + unknownCases + " " + unknownText + ")" : text;
}

export function buildReport(results: CaseResult[]): RunReport {
  const byPath = new Map<string, LabelScore>();
  for (const r of results) {
    for (const [path, s] of Object.entries(r.perField)) byPath.set(path, addScores(byPath.get(path) ?? EMPTY_SCORE, s));
  }
  const total = sumScores(byPath.values());
  const latencies = results.map((r) => r.latencyMs);
  return {
    perField: [...byPath].map(([p, s]) => row(p, s)).sort((a, b) => a.path.localeCompare(b.path)),
    total: { ...total, ...scoreMetrics(total) },
    cases: results.map((r) => ({
      name: r.name,
      status: r.status,
      statusOk: r.statusOk,
      issues: r.issues,
      precision: r.total.precision,
      recall: r.total.recall,
      costUsd: r.usage.costUsd,
      promptTokens: r.usage.promptTokens,
      completionTokens: r.usage.completionTokens,
      latencyMs: r.latencyMs,
    })),
    ...sumCost(results.map((r) => r.usage.costUsd)),
    avgLatencyMs: latencies.length === 0 ? 0 : latencies.reduce((a, b) => a + b, 0) / latencies.length,
    maxLatencyMs: Math.max(0, ...latencies),
    confusion: buildConfusion(results.flatMap((r) => (r.expectedType ? [{ expected: r.expectedType, predicted: r.predictedType }] : []))),
    classify: classifyStats(results.map((r) => ({ lowConfidence: r.lowClassifyConfidence }))),
    variants: buildVariantReport(results),
  };
}

const BaselineSchema = z.object({
  promptVersion: z.string(),
  perField: z.record(z.string(), z.object({ precision: z.number().nullable() })),
  total: z.object({ precision: z.number().nullable() }),
});
export type Baseline = z.infer<typeof BaselineSchema>;

export function parseBaseline(text: string): Baseline {
  return BaselineSchema.parse(JSON.parse(text));
}

export function toBaseline(report: RunReport): Baseline {
  return {
    promptVersion: PROMPT_VERSIONS,
    perField: Object.fromEntries(report.perField.map((f) => [f.path, { precision: f.precision }])),
    total: { precision: report.total.precision },
  };
}

const EPS = 1e-9;

function caseProblems(report: RunReport): string[] {
  const { evalMinPrecision, evalMinRecall } = CONFIG.thresholds;
  const out: string[] = [];
  for (const c of report.cases) {
    if (!c.statusOk) out.push(`${c.name}: review status is ${c.status}, not as expected`);
    if (c.precision !== null && c.precision < evalMinPrecision) out.push(`${c.name}: precision ${c.precision} < ${evalMinPrecision}`);
    if (c.recall !== null && c.recall < evalMinRecall) out.push(`${c.name}: recall ${c.recall} < ${evalMinRecall}`);
  }
  const accuracy = confusionAccuracy(report.confusion);
  const { evalMinClassifyAccuracy } = CONFIG.thresholds;
  if (accuracy !== null && accuracy < evalMinClassifyAccuracy) out.push(`classify: accuracy ${accuracy} < ${evalMinClassifyAccuracy}`);
  const variantAcc = variantAccuracy(report.variants.confusion);
  const { evalMinVariantAccuracy } = CONFIG.thresholds;
  if (variantAcc !== null && variantAcc < evalMinVariantAccuracy) out.push(`variant: accuracy ${variantAcc} < ${evalMinVariantAccuracy}`);
  return out;
}

const dropped = (before: number | null | undefined, now: number | null): boolean =>
  before != null && now !== null && now < before - EPS;

function baselineProblems(report: RunReport, baseline: Baseline): string[] {
  const out: string[] = [];
  for (const f of report.perField) {
    const before = baseline.perField[f.path]?.precision;
    if (dropped(before, f.precision)) out.push(`${f.path}: precision dropped from ${before} to ${f.precision}`);
  }
  const t = baseline.total.precision;
  if (dropped(t, report.total.precision)) out.push(`total: precision dropped from ${t} to ${report.total.precision}`);
  return out;
}

export function gateReport(report: RunReport, baseline: Baseline | null): string[] {
  return [...caseProblems(report), ...(baseline ? baselineProblems(report, baseline) : [])];
}

export type RunDiff = { kind: "field" | "case"; key: string; metric: string; before: number | string | null; after: number | string | null };

type Comparable = Pick<RunReport, "perField" | "cases">;

export function diffReports(prev: Comparable | null, next: Comparable): RunDiff[] {
  if (!prev) return [];
  const out: RunDiff[] = [];
  const prevFields = new Map(prev.perField.map((f) => [f.path, f]));
  for (const f of next.perField) {
    const p = prevFields.get(f.path);
    for (const metric of ["precision", "recall", "accuracy"] as const) {
      const before = p ? p[metric] : null;
      if (before !== f[metric]) out.push({ kind: "field", key: f.path, metric, before, after: f[metric] });
    }
  }
  const prevCases = new Map(prev.cases.map((c) => [c.name, c]));
  for (const c of next.cases) {
    const p = prevCases.get(c.name);
    if (p && p.status !== c.status) out.push({ kind: "case", key: c.name, metric: "status", before: p.status, after: c.status });
  }
  return out.slice(0, CONFIG.limits.maxEvalDiffs);
}
