import { z } from "zod";
import { CONFIG } from "../config";
import { ALL_VARIANTS } from "./lpaVariant";
import { DOC_TYPES } from "./types";

export const LabelSchema = z.object({
  path: z.string().min(1),
  status: z.enum(["found", "not_found", "ambiguous"]),
  value: z.unknown().optional(),
  quote: z.string().optional(),
  page: z.number().int().min(1).optional(),
  note: z.string().optional(),
  verified: z.boolean().optional(),
});
export type Label = z.infer<typeof LabelSchema>;

export const PacketChildSchema = z
  .object({
    start: z.number().int().min(1),
    end: z.number().int().min(1),
    docType: z.enum(DOC_TYPES),
    expectedStatus: z.enum(["complete", "needs_review"]).optional(),
    llm: z.record(z.string(), z.unknown()),
    labels: z.array(LabelSchema).optional(),
    expected: z.record(z.string(), z.unknown()).optional(),
  })
  .refine((c) => c.start <= c.end, { message: "A packet document needs start <= end." })
  .refine((c) => c.labels !== undefined || c.expected !== undefined, { message: "A packet document needs labels or expected." });
export type PacketChildFile = z.infer<typeof PacketChildSchema>;

export const GoldenCaseSchema = z
  .object({
    name: z.string().min(1),
    docType: z.enum(DOC_TYPES).optional(),
    pdf: z.string().min(1).optional(),
    pages: z
      .array(
        z.object({
          page: z.number().int().min(1),
          text: z.string(),
          scanned: z.boolean().optional(),
          ocrConfidence: z.number().min(0).max(1).optional(),
        }),
      )
      .optional(),
    pagesFrom: z.string().optional(),
    expectedStatus: z.enum(["complete", "needs_review"]).optional(),
    formVariant: z.enum(ALL_VARIANTS).optional(),
    footers: z.array(z.object({ page: z.number().int().min(1), text: z.string() })).max(CONFIG.limits.maxPages).optional(),
    llm: z.record(z.string(), z.unknown()).default({}),
    labels: z.array(LabelSchema).optional(),
    expected: z.record(z.string(), z.unknown()).optional(),
    packet: z.array(PacketChildSchema).min(2).optional(),
  })
  .refine((c) => c.pages !== undefined || c.pagesFrom !== undefined, { message: "A case needs pages or pagesFrom." })
  .refine((c) => c.packet !== undefined || c.labels !== undefined || c.expected !== undefined, {
    message: "A case needs labels, expected or packet.",
  });
export type GoldenCaseFile = z.infer<typeof GoldenCaseSchema>;

export const LabelFileSchema = z.object({
  sample: z.string().min(1),
  docType: z.enum(DOC_TYPES),
  note: z.string().optional(),
  formVariant: z.enum(ALL_VARIANTS).optional(),
  labels: z.array(LabelSchema).min(1),
});
export type LabelFile = z.infer<typeof LabelFileSchema>;

export function labelsOf(c: Pick<GoldenCaseFile, "labels" | "expected">): Label[] {
  if (c.labels) return c.labels;
  return Object.entries(c.expected ?? {}).map(([path, value]) => ({ path, status: "found" as const, value }));
}

export function splitPages(markdown: string): { page: number; text: string }[] {
  return markdown
    .split(/^<!-- page -->\n/m)
    .map((text, i) => ({ page: i + 1, text: text.trimEnd() }));
}
