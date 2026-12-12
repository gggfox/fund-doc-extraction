import { labelsOf, type Label, type PacketChildFile } from "./labels";
import { pagesIn, planSplit, sameRange, type PageRange } from "./packet";
import type { LlmClient, LlmUsage } from "./llm";
import { DEFAULT_MODEL_SETTINGS, type ModelSettings } from "./modelConfig";
import { memoryOps } from "./stages/memory";
import { documentRun, runStages } from "./stages/run";
import { ocrSummary, type OcrSummary } from "./ocr";
import { recordedLlm } from "./recorded";
import { scoreLabels, scoreMetrics, sumScores, type LabelScore, type ScoreMetrics } from "./evalScore";
import { type FormVariant } from "./lpaVariant";
import type { DocType, Issue, Page, PageFooter } from "./types";

export type GoldenCase = {
  name: string;
  pages: Page[];
  llm: { classification?: unknown; w9?: unknown; lpa?: unknown; [schemaName: string]: unknown };
  docType?: DocType;
  expected?: Record<string, unknown>;
  labels?: Label[];
  expectedStatus?: "complete" | "needs_review";
  parseIssues?: Issue[];
  packet?: PacketChildFile[];
  formVariant?: FormVariant;
  footers?: PageFooter[];
  pdf?: string;
};

export type CaseResult = {
  name: string;
  expectedType?: DocType;
  predictedType: DocType;
  expectedVariant?: FormVariant;
  predictedVariant?: FormVariant;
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
  ocr?: OcrSummary;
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
  settings: ModelSettings = DEFAULT_MODEL_SETTINGS,
): Promise<CaseResult> {
  const labels = labelsOf(c);
  const ocr = ocrSummary(c.pages, true);
  const ops = memoryOps(c.pages, llm, [], { parseIssues: c.parseIssues ?? [], settings, ...(c.footers ? { footers: c.footers } : {}) });
  const start = now();
  const result = documentRun(await runStages(ops, c.name));
  const latencyMs = now() - start;
  const scores = scoreLabels(labels, result.fields);
  const verifiedPaths = labels.filter((l) => l.verified !== false).map((l) => l.path);
  return {
    name: c.name,
    ...(c.docType ? { expectedType: c.docType } : {}),
    predictedType: result.docType,
    ...(c.formVariant ? { expectedVariant: c.formVariant } : {}),
    ...(result.formVariant ? { predictedVariant: result.formVariant } : {}),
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
    ...(ocr.scanned_pages > 0 ? { ocr } : {}),
  };
}

export type GoldenResult = { results: CaseResult[]; problems: string[] };

const rangeText = (ranges: PageRange[]) => ranges.map((r) => `${r.start}-${r.end}`).join(", ");

export function splitProblems(c: Pick<GoldenCase, "name" | "pages" | "packet">): string[] {
  const plan = planSplit(c.pages);
  const found = plan.kind === "packet" ? plan.ranges : [];
  const wanted = (c.packet ?? []).map(({ start, end }) => ({ start, end }));
  const same = found.length === wanted.length && found.every((r, i) => wanted[i] !== undefined && sameRange(r, wanted[i]));
  return same ? [] : [`${c.name}: split found pages [${rangeText(found)}], expected [${rangeText(wanted)}]`];
}

export async function evalGolden(
  c: GoldenCase,
  llm?: LlmClient,
  now: () => number = Date.now,
  settings: ModelSettings = DEFAULT_MODEL_SETTINGS,
): Promise<GoldenResult> {
  if (!c.packet) return { results: [await evalCase(c, llm, now, settings)], problems: [] };
  const results: CaseResult[] = [];
  for (const [i, child] of c.packet.entries()) {
    const childCase: GoldenCase = {
      name: `${c.name}/${i + 1}`,
      pages: pagesIn(c.pages, child),
      llm: child.llm,
      docType: child.docType,
      ...(child.labels ? { labels: child.labels } : {}),
      ...(child.expected ? { expected: child.expected } : {}),
      ...(child.expectedStatus ? { expectedStatus: child.expectedStatus } : {}),
    };
    results.push(await evalCase(childCase, llm ?? recordedClient(childCase), now, settings));
  }
  return { results, problems: splitProblems(c) };
}
