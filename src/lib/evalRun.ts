import { labelsOf, type Label } from "./labels";
import type { LlmClient, LlmUsage } from "./llm";
import { memoryOps } from "./stages/memory";
import { runStages } from "./stages/run";
import { recordedLlm } from "./recorded";
import { scoreLabels, scoreMetrics, sumScores, type LabelScore, type ScoreMetrics } from "./evalScore";
import type { DocType, Issue, Page } from "./types";

export type GoldenCase = {
  name: string;
  pages: Page[];
  llm: { classification?: unknown; w9?: unknown; lpa?: unknown; [schemaName: string]: unknown };
  docType?: DocType;
  expected?: Record<string, unknown>;
  labels?: Label[];
  expectedStatus?: "complete" | "needs_review";
  parseIssues?: Issue[];
};

export type CaseResult = {
  name: string;
  expectedType?: DocType;
  predictedType: DocType;
  lowClassifyConfidence: boolean;
  status: string;
  statusOk: boolean;
  issues: number;
  issueCodes: string[];
  perField: Record<string, LabelScore & ScoreMetrics>;
  total: LabelScore & ScoreMetrics;
  usage: LlmUsage;
  latencyMs: number;
  unverifiedLabels: number;
  verifiedTotal: LabelScore & ScoreMetrics;
};

export type EvalReport = CaseResult;

export function recordedClient(c: Pick<GoldenCase, "llm">): LlmClient {
  return recordedLlm(Object.fromEntries(Object.entries(c.llm).map(([k, v]) => [k, () => v])));
}

const withMetrics = (s: LabelScore) => ({ ...s, ...scoreMetrics(s) });

export async function evalCase(
  c: GoldenCase,
  llm: LlmClient = recordedClient(c),
  now: () => number = Date.now,
): Promise<CaseResult> {
  const labels = labelsOf(c);
  const ops = memoryOps(c.pages, llm, [], c.parseIssues ?? []);
  const start = now();
  const result = await runStages(ops, c.name);
  const latencyMs = now() - start;
  const scores = scoreLabels(labels, result.fields);
  const verifiedPaths = labels.filter((l) => l.verified !== false).map((l) => l.path);
  return {
    name: c.name,
    ...(c.docType ? { expectedType: c.docType } : {}),
    predictedType: result.docType,
    lowClassifyConfidence: result.issues.some((i) => i.code === "low_classify_confidence"),
    status: result.status,
    statusOk: c.expectedStatus === undefined || c.expectedStatus === result.status,
    issues: result.issues.length,
    issueCodes: [...new Set(result.issues.map((i) => i.code))],
    perField: Object.fromEntries(Object.entries(scores).map(([k, s]) => [k, withMetrics(s)])),
    total: withMetrics(sumScores(Object.values(scores))),
    usage: ops.state.usage,
    latencyMs,
    unverifiedLabels: labels.length - verifiedPaths.length,
    verifiedTotal: withMetrics(sumScores(verifiedPaths.flatMap((p) => (scores[p] ? [scores[p]] : [])))),
  };
}
