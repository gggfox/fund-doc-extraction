import type { Classification, DocType, Issue, ReviewStatus } from "../types";
import type { LlmUsage } from "../llm";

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

export type Halt = { ok: false; issue: Issue };

export type ScanOut = { ok: true } | { ok: false; reason: string };
export class QuarantineError extends Error {
  constructor(readonly reason: string) {
    super(reason);
    this.name = "QuarantineError";
  }
}
export type ParseOut = { pageCount: number };
export type ClassifyOut = { ok: true; classification: Classification; usage: LlmUsage } | Halt;
export type EvidenceOut = { text: string; strategy: "whole_document" | "truncated"; issues: Issue[] };
export type ExtractOut =
  | { ok: true; doc: Record<string, unknown>; usage: LlmUsage; validationRetries: number }
  | Halt;
export type VerifyOut = { issues: Issue[] };
export type ReviewOut = { status: ReviewStatus };
export type StoreIn = {
  docType: DocType;
  classification: Classification | null;
  fields: Record<string, unknown> | null;
  issues: Issue[];
  status: ReviewStatus;
  validationRetries: number;
};
export type StoreOut = { runId: string };
export type EvaluateOut = { checked: number; correct: number; precision: number | null } | null;

export interface StageOps {
  ingest(jobId: string): Promise<unknown>;
  scan(jobId: string): Promise<ScanOut>;
  parse(jobId: string): Promise<ParseOut>;
  classify(jobId: string): Promise<ClassifyOut>;
  evidence(jobId: string, docType: DocType): Promise<EvidenceOut>;
  extract(jobId: string, docType: DocType, context: string): Promise<ExtractOut>;
  verify(jobId: string, docType: DocType, doc: Record<string, unknown>): Promise<VerifyOut>;
  review(jobId: string, issues: Issue[]): Promise<ReviewOut>;
  store(jobId: string, input: StoreIn): Promise<StoreOut>;
  evaluate(jobId: string, runId: string): Promise<EvaluateOut>;
}
