import { metrics, scoreFields, total, type FieldScore, type Metrics } from "./evalMetrics";
import { runPipeline } from "./pipeline";
import { recordedLlm } from "./recorded";
import type { LlmClient } from "./llm";
import type { Page } from "./types";

export type GoldenCase = {
  name: string;
  pages: Page[];
  llm: { classification: unknown; w9: unknown };
  expected: Record<string, unknown>;
};

export type EvalReport = {
  name: string;
  perField: Record<string, FieldScore & Metrics>;
  total: Metrics;
  status: string;
  issues: number;
};

export function recordedClient(c: GoldenCase): LlmClient {
  return recordedLlm({ classification: () => c.llm.classification, w9: () => c.llm.w9 });
}

export async function evalCase(c: GoldenCase, llm: LlmClient = recordedClient(c)): Promise<EvalReport> {
  const result = await runPipeline(c.pages, llm);
  const scores = scoreFields(c.expected, (result.fields ?? {}) as Record<string, { value: unknown; status?: string }>);
  return {
    name: c.name,
    perField: Object.fromEntries(Object.entries(scores).map(([k, s]) => [k, { ...s, ...metrics(s) }])),
    total: metrics(total(scores)),
    status: result.status,
    issues: result.issues.length,
  };
}
