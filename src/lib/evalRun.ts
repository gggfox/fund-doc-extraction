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
  perField: Record<string, boolean>;
  accuracy: number;
  status: string;
  issues: number;
};

export function recordedClient(c: GoldenCase): LlmClient {
  return recordedLlm({ classification: () => c.llm.classification, w9: () => c.llm.w9 });
}

export async function evalCase(c: GoldenCase, llm: LlmClient = recordedClient(c)): Promise<EvalReport> {
  const result = await runPipeline(c.pages, llm);
  const fields = (result.fields ?? {}) as Record<string, { value: unknown }>;
  const perField = Object.fromEntries(
    Object.entries(c.expected).map(([k, v]) => [k, fields[k]?.value === v]),
  );
  const hits = Object.values(perField).filter(Boolean).length;
  const total = Object.keys(perField).length;
  return {
    name: c.name,
    perField,
    accuracy: total === 0 ? 0 : hits / total,
    status: result.status,
    issues: result.issues.length,
  };
}
