import { z } from "zod";
import { ClassificationSchema, IssueSchema } from "../types";
import type { ClassifyOut, ExtractOut, ParseOut } from "./types";

export type ResumableStage = "parse" | "classify" | "extract";

export type ResumeRow = {
  step: string;
  state: string;
  startedAt: number;
  checkpoint?: unknown;
  model?: string | undefined;
  promptVersion?: string | undefined;
};

export type ResumeExpect = { step: ResumableStage; model?: string | undefined; promptVersion?: string | undefined };

export function findResumable<T extends ResumeRow>(rows: readonly T[], want: ResumeExpect): T | null {
  const fit = rows.filter(
    (r) => r.step === want.step && r.state === "succeeded" && r.checkpoint !== undefined && r.model === want.model && r.promptVersion === want.promptVersion,
  );
  return fit.reduce<T | null>((best, r) => (best && best.startedAt >= r.startedAt ? best : r), null);
}

const Usage = z.object({
  promptTokens: z.number(),
  completionTokens: z.number(),
  cachedTokens: z.number(),
  costUsd: z.number().nullable(),
  costNote: z.exactOptional(z.string()),
});
const Guards = z.array(z.object({ name: z.string(), passed: z.boolean(), detail: z.exactOptional(z.string()) }));
const Range = z.object({ start: z.number(), end: z.number() });
const Split = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("single") }),
  z.object({ kind: z.literal("packet"), ranges: z.array(Range) }),
  z.object({ kind: z.literal("over_limit"), documents: z.number(), pages: z.number() }),
]);
const Parse = z.object({
  pageCount: z.number(),
  issues: z.exactOptional(z.array(IssueSchema)),
  split: Split,
  footers: z.exactOptional(z.array(z.object({ page: z.number(), text: z.string() }))),
});
const Classify = z.object({ ok: z.literal(true), classification: ClassificationSchema, usage: Usage, guards: Guards, model: z.string() });
const Extract = z.object({
  ok: z.literal(true),
  doc: z.record(z.string(), z.unknown()),
  usage: Usage,
  validationRetries: z.number(),
  guards: Guards,
  model: z.string(),
});

function parsed<T>(schema: z.ZodType<T>, raw: unknown): T | null {
  const r = schema.safeParse(raw);
  return r.success ? r.data : null;
}

export const resumeParse = (raw: unknown): ParseOut | null => parsed<ParseOut>(Parse, raw);
export const resumeClassify = (raw: unknown): ClassifyOut | null => parsed<ClassifyOut>(Classify, raw);
export const resumeExtract = (raw: unknown): ExtractOut | null => parsed<ExtractOut>(Extract, raw);
