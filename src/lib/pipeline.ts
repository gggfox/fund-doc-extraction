import { CONFIG } from "../config";
import { classify } from "./classify";
import { DOC_TYPE_DEFS } from "./doctypes";
import { extract } from "./extract";
import type { LlmClient } from "./llm";
import { reviewStatus } from "./review";
import type { Issue, Page, PipelineResult } from "./types";
import { verify } from "./verify";

export async function runPipeline(pages: Page[], llm: LlmClient): Promise<PipelineResult> {
  const classification = await classify(pages, llm);
  const issues: Issue[] = [];
  if (classification.confidence < CONFIG.thresholds.minClassifyConfidence) {
    issues.push({ path: "doc_type", code: "low_classify_confidence", message: "Low classification confidence." });
  }
  if (classification.doc_type === "other") {
    issues.push({ path: "doc_type", code: "unsupported_doc_type", message: "Document type is not supported." });
    return { docType: "other", classification, fields: null, issues, status: reviewStatus(issues) };
  }
  const def = DOC_TYPE_DEFS[classification.doc_type];
  if (!def.enabled) {
    issues.push({ path: "doc_type", code: "extractor_not_implemented", message: `Extractor for ${classification.doc_type} is a stub.` });
    return { docType: classification.doc_type, classification, fields: null, issues, status: reviewStatus(issues) };
  }
  const doc = await extract(pages, llm, def, classification.doc_type);
  issues.push(...verify(doc, pages, def.rules));
  return {
    docType: classification.doc_type,
    classification,
    fields: doc as Record<string, unknown>,
    issues,
    status: reviewStatus(issues),
  };
}
