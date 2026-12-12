import { z } from "zod";
import type { FormVariant } from "./lpaVariant";

export const DOC_TYPES = ["w9", "lpa", "other"] as const;
export type DocType = (typeof DOC_TYPES)[number];
export const EXTRACTABLE_DOC_TYPES = ["w9", "lpa"] as const satisfies readonly DocType[];
export type ExtractableDocType = (typeof EXTRACTABLE_DOC_TYPES)[number];

export function isDocType(s: string): s is DocType {
  return DOC_TYPES.some((t) => t === s);
}

export function isExtractableDocType(s: string): s is ExtractableDocType {
  return s !== "other" && isDocType(s);
}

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

export type Page = {
  page: number;
  text: string;
  width?: number;
  height?: number;
  scanned?: boolean;
  ocrConfidence?: number;
};

export type Bbox = { l: number; t: number; r: number; b: number };

export type EvidenceBox = Bbox & { page: number };

export const BLOCK_KINDS = ["text", "heading", "table"] as const;
export type BlockKind = (typeof BLOCK_KINDS)[number];

export type Block = { page: number; endPage: number; kind: BlockKind; text: string; bbox: Bbox };

export type Cell = {
  row: number;
  col: number;
  rowSpan: number;
  colSpan: number;
  text: string;
  header: boolean;
};

export type Table = {
  page: number;
  endPage: number;
  rows: number;
  cols: number;
  cells: Cell[];
  markdown: string;
  atTop: boolean;
  atBottom: boolean;
  bbox?: Bbox;
};

export type PageFooter = { page: number; text: string };

export type ParsedDoc = { pages: Page[]; tables: Table[]; blocks: Block[]; footers?: PageFooter[] };

export const ClassificationSchema = z.object({
  doc_type: z.enum(DOC_TYPES),
  confidence: z.number().min(0).max(1),
});
export type Classification = z.infer<typeof ClassificationSchema>;

export const IssueSchema = z.object({ path: z.string(), code: z.string(), message: z.string() });
export type Issue = z.infer<typeof IssueSchema>;

const IssuesSchema = z.array(IssueSchema);

export function parseIssues(raw: unknown): Issue[] {
  return IssuesSchema.parse(raw ?? []);
}

export type ReviewStatus = "complete" | "needs_review";

export type PipelineResult = {
  docType: DocType;
  classification: Classification;
  fields: Record<string, unknown> | null;
  issues: Issue[];
  status: ReviewStatus;
  formVariant?: FormVariant;
};
