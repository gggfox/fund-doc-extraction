import { CONFIG } from "../../config";
import { DOC_TYPE_DEFS } from "../doctypes";
import { collectFields } from "../verify";
import type { PageRange, SplitPlan } from "../packet";
import { detectVariant, UNKNOWN_VARIANT_CODE, type FormVariant } from "../lpaVariant";
import type { Classification, Issue, PageFooter, PipelineResult } from "../types";
import { QuarantineError, type StageOps, type StoreIn } from "./types";

export type RunOutcome = PipelineResult & { runId: string };
export type PacketOutcome<J extends string = string> = { kind: "packet"; ranges: PageRange[]; children: J[] };
export type StagesOutcome<J extends string = string> = ({ kind: "document" } & RunOutcome) | PacketOutcome<J>;

export function documentRun(out: StagesOutcome): RunOutcome {
  if (out.kind === "packet") throw new Error(`Expected one document. The split found ${out.ranges.length} documents.`);
  return out;
}

export async function runStages<J extends string, R extends string>(ops: StageOps<J, R>, jobId: J): Promise<StagesOutcome<J>> {
  await ops.ingest(jobId);
  const scan = await ops.scan(jobId);
  if (!scan.ok) throw new QuarantineError(scan.reason);
  const parsed = await ops.parse(jobId);
  const { split } = parsed;
  if (split.kind === "packet") {
    const { children } = await ops.split(jobId, split.ranges);
    return { kind: "packet", ranges: split.ranges, children };
  }
  const issues: Issue[] = [...(parsed.issues ?? []), ...overLimitIssues(split)];
  return { kind: "document", ...(await runDocument(ops, jobId, issues, parsed.footers)) };
}

function overLimitIssues(split: SplitPlan): Issue[] {
  if (split.kind !== "over_limit") return [];
  const { maxPacketDocuments, maxPages } = CONFIG.limits;
  return [{
    path: "doc_type",
    code: "packet_over_limit",
    message: `The file looks like a packet of ${split.documents} documents and ${split.pages} pages. The limit is ${maxPacketDocuments} documents and ${maxPages} pages, so it was not split.`,
  }];
}

async function runDocument<J extends string, R extends string>(
  ops: StageOps<J, R>,
  jobId: J,
  issues: Issue[],
  footers?: PageFooter[],
): Promise<RunOutcome> {
  const cls = await ops.classify(jobId);
  if (!cls.ok) return finish(ops, jobId, { classification: null, docType: "other", fields: null, issues: [...issues, cls.issue], validationRetries: 0 });
  const classification = cls.classification;
  if (classification.confidence < CONFIG.thresholds.minClassifyConfidence) {
    issues.push({ path: "doc_type", code: "low_classify_confidence", message: "Low classification confidence." });
  }
  if (classification.doc_type === "other") {
    issues.push({ path: "doc_type", code: "unsupported_doc_type", message: "Document type is not supported." });
    return finish(ops, jobId, { classification, docType: "other", fields: null, issues, validationRetries: 0 });
  }
  const docType = classification.doc_type;
  if (!DOC_TYPE_DEFS[docType].enabled) {
    issues.push({ path: "doc_type", code: "extractor_not_implemented", message: `Extractor for ${docType} is a stub.` });
    return finish(ops, jobId, { classification, docType, fields: null, issues, validationRetries: 0 });
  }

  const formVariant = docType === "lpa" && footers ? detectVariant(footers).variant : undefined;
  if (formVariant === "unknown") issues.push(UNKNOWN_VARIANT_ISSUE);
  const evidence = await ops.evidence(jobId, docType);
  issues.push(...evidence.issues);
  const ext = await ops.extract(jobId, docType, evidence.text, formVariant);
  if (!ext.ok) {
    issues.push(ext.issue);
    return finish(ops, jobId, { classification, docType, fields: null, issues, validationRetries: 0, formVariant });
  }
  const verified = await ops.verify(jobId, { docType, doc: ext.doc, context: evidence.text, ...(formVariant ? { variant: formVariant } : {}) });
  issues.push(...verified.issues);
  if (evidence.strategy === "section_retrieval") issues.push(...notFoundAfterRetrieval(ext.doc));
  return finish(ops, jobId, { classification, docType, fields: ext.doc, issues, validationRetries: ext.validationRetries, formVariant });
}

const UNKNOWN_VARIANT_ISSUE: Issue = {
  path: "form_variant",
  code: UNKNOWN_VARIANT_CODE,
  message: "The page footers do not match a known LPA form variant.",
};

function notFoundAfterRetrieval(doc: unknown): Issue[] {
  return collectFields(doc)
    .filter(([, f]) => f.status === "not_found")
    .map(([path]) => ({
      path,
      code: "not_found_after_retrieval",
      message: "Field not found. The model saw only some sections, so a section may be missing.",
    }));
}

type Finish = Omit<StoreIn, "classification" | "status" | "formVariant"> & { classification: Classification | null; formVariant?: FormVariant | undefined };

async function finish<J extends string, R extends string>(ops: StageOps<J, R>, jobId: J, f: Finish): Promise<RunOutcome> {
  const { classification, docType, fields, issues, validationRetries, formVariant } = f;
  const { status } = await ops.review(jobId, issues);
  const { runId } = await ops.store(jobId, { docType, classification, fields, issues, status, validationRetries, ...(formVariant ? { formVariant } : {}) });
  await ops.evaluate(jobId, runId);
  return {
    runId,
    docType,
    classification: classification ?? { doc_type: "other", confidence: 0 },
    fields,
    issues,
    status,
    ...(formVariant ? { formVariant } : {}),
  };
}
