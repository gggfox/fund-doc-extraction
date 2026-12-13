import type { Classification, DocType, ExtractableDocType, Issue, ReviewStatus } from "../types";
import type { GuardResult } from "../guards";
import type { LlmUsage } from "../llm";
import type { PageRange, SplitPlan } from "../packet";
import type { FormVariant } from "../lpaVariant";
import type { PageFooter } from "../types";

export const STAGES = [
  "ingest",
  "scan",
  "parse",
  "classify",
  "evidence",
  "extract",
  "verify",
  "review",
  "store",
  "evaluate",
] as const;
export type Stage = (typeof STAGES)[number];

export type Halt = { ok: false; issue: Issue; usage?: LlmUsage; guards?: GuardResult[] };

export type ScanOut = { ok: true } | { ok: false; reason: string };
export class QuarantineError extends Error {
  constructor(readonly reason: string) {
    super(reason);
    this.name = "QuarantineError";
  }
}
export type ParseOut = { pageCount: number; issues?: Issue[]; split: SplitPlan; footers?: PageFooter[] };
export type SplitOut<J extends string = string> = { children: J[] };
export type ContextPath = "whole_document" | "section_retrieval" | "truncated";
export type ClassifyOut = { ok: true; classification: Classification; usage: LlmUsage; guards: GuardResult[]; model: string } | Halt;
export type EvidenceOut = {
  text: string;
  strategy: ContextPath;
  issues: Issue[];
  guards: GuardResult[];
  tokens: number;
  budgetTokens: number;
  sectionsIncluded: number;
  sectionsTotal: number;
};
export type ExtractOut =
  | { ok: true; doc: Record<string, unknown>; usage: LlmUsage; validationRetries: number; guards: GuardResult[]; model: string }
  | Halt;
export type CrossCheckInfo = { model: string; checked: number; disagreements: number };
export type VerifyOut = { issues: Issue[]; guards: GuardResult[]; usage?: LlmUsage; crossCheck?: CrossCheckInfo };
export type VerifyIn = { docType: ExtractableDocType; doc: Record<string, unknown>; context: string; variant?: FormVariant };
export type ReviewOut = { status: ReviewStatus };
export type StoreIn = {
  docType: DocType;
  classification: Classification | null;
  fields: Record<string, unknown> | null;
  issues: Issue[];
  status: ReviewStatus;
  validationRetries: number;
  formVariant?: FormVariant;
};
export type StoreOut<R extends string = string> = { runId: R };
export type EvaluateOut = { checked: number; correct: number; precision: number | null } | null;

export interface StageOps<J extends string = string, R extends string = string> {
  ingest(jobId: J): Promise<unknown>;
  scan(jobId: J): Promise<ScanOut>;
  parse(jobId: J): Promise<ParseOut>;
  split(jobId: J, ranges: PageRange[]): Promise<SplitOut<J>>;
  classify(jobId: J): Promise<ClassifyOut>;
  evidence(jobId: J, docType: ExtractableDocType): Promise<EvidenceOut>;
  extract(jobId: J, docType: ExtractableDocType, context: string, variant?: FormVariant): Promise<ExtractOut>;
  verify(jobId: J, input: VerifyIn): Promise<VerifyOut>;
  review(jobId: J, issues: Issue[]): Promise<ReviewOut>;
  store(jobId: J, input: StoreIn): Promise<StoreOut<R>>;
  evaluate(jobId: J, runId: R): Promise<EvaluateOut>;
}
