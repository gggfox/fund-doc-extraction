import { budgetIssue } from "../budget";
import { DOC_TYPE_DEFS } from "../doctypes";
import { scoreFields, total, metrics } from "../evalMetrics";
import { isRecord } from "../isRecord";
import { readField } from "../paths";
import { classify, classifyPrompt } from "../classify";
import { CLASSIFY_SYSTEM } from "../schemas/classify";
import { extract, EXTRACT_SYSTEM, ExtractionError } from "../extract";
import { normalizeDoc } from "../fieldNormalize";
import { guard, type GuardResult } from "../guards";
import type { LlmClient, LlmUsage } from "../llm";
import { DEFAULT_MODEL_SETTINGS, type ModelSettings } from "../modelConfig";
import { fitsContext } from "../tokens";
import type { DocType, Issue, Page } from "../types";
import { collectFields, EVIDENCE_CODES, verify } from "../verify";
import type { ClassifyOut, EvaluateOut, ExtractOut, Halt, VerifyOut } from "./types";

const tooLarge = (model: string, text: string, windows: ReadonlyMap<string, number>): { issue: Issue; guard: GuardResult } | null => {
  const fit = fitsContext(model, text, windows);
  if (fit.fits) return null;
  const message = `Prompt has about ${fit.tokens} tokens. Budget is ${fit.budget}.`;
  return { issue: { path: "context", code: "context_too_large", message }, guard: guard("context_fit", false, message) };
};

const haltValidation = (e: unknown, name: string): Halt => {
  if (!(e instanceof ExtractionError)) throw e;
  return {
    ok: false,
    issue: { path: name, code: "validation_failed", message: e.message },
    usage: e.usage,
    guards: [guard("schema_valid", false, e.message)],
  };
};

export type StageRun = { used: LlmUsage; settings?: ModelSettings };

export async function classifyStage(pages: Page[], llm: LlmClient, run: StageRun): Promise<ClassifyOut> {
  const { models, contextTokens } = run.settings ?? DEFAULT_MODEL_SETTINGS;
  const issue = budgetIssue(run.used);
  if (issue) return { ok: false, issue };
  const big = tooLarge(models.classify, CLASSIFY_SYSTEM + classifyPrompt(pages), contextTokens);
  if (big) return { ok: false, issue: big.issue, guards: [big.guard] };
  try {
    const { classification, usage, validationRetries } = await classify(pages, llm, models.classify);
    return {
      ok: true,
      classification,
      usage,
      guards: [guard("schema_valid", true, `${validationRetries} retries`), guard("context_fit", true)],
    };
  } catch (e) {
    return haltValidation(e, "classification");
  }
}

export async function extractStage(
  context: string,
  docType: Exclude<DocType, "other">,
  llm: LlmClient,
  run: StageRun,
): Promise<ExtractOut> {
  const { models, contextTokens } = run.settings ?? DEFAULT_MODEL_SETTINGS;
  const issue = budgetIssue(run.used);
  if (issue) return { ok: false, issue };
  const big = tooLarge(models.extract, EXTRACT_SYSTEM + context, contextTokens);
  if (big) return { ok: false, issue: big.issue, guards: [big.guard] };
  try {
    const r = await extract(context, llm, { ...DOC_TYPE_DEFS[docType], model: models.extract }, docType);
    if (!isRecord(r.doc)) throw new Error("Extracted document is not an object.");
    const normalized = normalizeDoc(r.doc);
    return {
      ok: true,
      doc: normalized.doc,
      usage: r.usage,
      validationRetries: r.validationRetries,
      guards: [guard("schema_valid", true, `${r.validationRetries} retries`), guard("context_fit", true), ...normalized.guards],
    };
  } catch (e) {
    return haltValidation(e, docType);
  }
}

export function verifyStage(docType: Exclude<DocType, "other">, doc: unknown, pages: Page[]): VerifyOut {
  const def = DOC_TYPE_DEFS[docType];
  const issues = verify(doc, pages, def.rules);
  const checked = collectFields(doc).length;
  const evidenceFailed = issues.filter((i) => EVIDENCE_CODES.has(i.code)).length;
  const ruleIssues = issues.filter((i) => i.code.startsWith("rule_")).length;
  return {
    issues,
    guards: [
      guard("evidence_check", evidenceFailed === 0, `${checked} fields checked, ${evidenceFailed} failed`),
      guard("business_rules", ruleIssues === 0, `${ruleIssues} rule issues`),
    ],
  };
}

export type CorrectedCase = { path: string; expected: unknown };

export function evaluateStage(
  fields: Record<string, unknown> | null,
  cases: CorrectedCase[],
): EvaluateOut {
  if (cases.length === 0 || !fields) return null;
  const actual = Object.fromEntries(
    cases.map((c) => [c.path, readField(fields, c.path)]),
  );
  const scores = scoreFields(Object.fromEntries(cases.map((c) => [c.path, c.expected])), actual);
  const t = total(scores);
  return { checked: t.expected, correct: t.correct, precision: metrics(t).precision };
}
