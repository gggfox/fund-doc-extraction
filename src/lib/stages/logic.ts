import { budgetIssue } from "../budget";
import { classify } from "../classify";
import { DOC_TYPE_DEFS } from "../doctypes";
import { scoreFields, total, metrics } from "../evalMetrics";
import { getByPath } from "../paths";
import { extract } from "../extract";
import type { LlmClient, LlmUsage } from "../llm";
import type { DocType, Issue, Page } from "../types";
import { verify } from "../verify";
import type { ClassifyOut, EvaluateOut, ExtractOut, VerifyOut } from "./types";

export async function classifyStage(pages: Page[], llm: LlmClient, used: LlmUsage): Promise<ClassifyOut> {
  const issue = budgetIssue(used);
  if (issue) return { ok: false, issue };
  const { classification, usage } = await classify(pages, llm);
  return { ok: true, classification, usage };
}

export async function extractStage(
  context: string,
  docType: Exclude<DocType, "other">,
  llm: LlmClient,
  used: LlmUsage,
): Promise<ExtractOut> {
  const issue = budgetIssue(used);
  if (issue) return { ok: false, issue };
  const r = await extract(context, llm, DOC_TYPE_DEFS[docType], docType);
  return { ok: true, doc: r.doc as Record<string, unknown>, usage: r.usage, validationRetries: r.validationRetries };
}

export function verifyStage(docType: Exclude<DocType, "other">, doc: unknown, pages: Page[]): VerifyOut {
  return { issues: verify(doc, pages, DOC_TYPE_DEFS[docType].rules) as Issue[] };
}

export type CorrectedCase = { path: string; expected: unknown };

export function evaluateStage(
  fields: Record<string, { value: unknown; status?: string }> | null,
  cases: CorrectedCase[],
): EvaluateOut {
  if (cases.length === 0 || !fields) return null;
  const actual = Object.fromEntries(
    cases.map((c) => [c.path, getByPath(fields, c.path) as { value: unknown; status?: string } | undefined]),
  );
  const scores = scoreFields(Object.fromEntries(cases.map((c) => [c.path, c.expected])), actual);
  const t = total(scores);
  return { checked: t.expected, correct: t.correct, precision: metrics(t).precision };
}
