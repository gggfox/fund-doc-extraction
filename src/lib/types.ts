import { z } from "zod";

export const DOC_TYPES = ["w9", "lpa", "other"] as const;
export type DocType = (typeof DOC_TYPES)[number];

export const FIELD_STATUS = ["found", "not_found", "ambiguous"] as const;

export const EvidenceSchema = z.object({
  quote: z.string(),
  page: z.number().int().min(1),
});
export type Evidence = z.infer<typeof EvidenceSchema>;

export function fieldSchema<T extends z.ZodType>(value: T) {
  return z.object({
    value: value.nullable(),
    status: z.enum(FIELD_STATUS),
    evidence: EvidenceSchema.nullable(),
    confidence: z.number().min(0).max(1),
  });
}

export type ExtractedField = {
  value: unknown;
  status: (typeof FIELD_STATUS)[number];
  evidence: Evidence | null;
  confidence: number;
};

export type Page = { page: number; text: string };

export const ClassificationSchema = z.object({
  doc_type: z.enum(DOC_TYPES),
  confidence: z.number().min(0).max(1),
});
export type Classification = z.infer<typeof ClassificationSchema>;

export type Issue = { path: string; code: string; message: string };

export type ReviewStatus = "complete" | "needs_review";

export type PipelineResult = {
  docType: DocType;
  classification: Classification;
  fields: Record<string, unknown> | null;
  issues: Issue[];
  status: ReviewStatus;
};
