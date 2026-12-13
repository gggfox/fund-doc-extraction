"use node";
import { v } from "convex/values";
import { doclingConfig, openRouterBaseUrl, requireOpenRouterKey, scanSettings } from "../src/lib/env";
import { decideScan, scanFile } from "../src/lib/scan";
import { openRouterClient, ZERO_USAGE } from "../src/lib/llm";
import { parseWithDocling } from "../src/lib/docling";
import { cleanLayout, nullCellIssues } from "../src/lib/layout";
import { findHiddenText, parseStageIssues } from "../src/lib/hiddenText";
import { parsePdf } from "../src/lib/parse";
import { ocrIssues, ocrSummary } from "../src/lib/ocr";
import { footersOfPages, storedPages } from "../src/lib/pageLayout";
import { pagesIn, planSplit } from "../src/lib/packet";
import { buildEvidence, refGraphOfPages } from "../src/lib/stages/evidence";
import { classifyStage, extractStage, verifyWithCrossCheck } from "../src/lib/stages/logic";
import type { ClassifyOut, EvidenceOut, ExtractOut, ParseOut, ScanOut, VerifyOut } from "../src/lib/stages/types";
import { guardSummary, type GuardResult } from "../src/lib/guards";
import { estimateTokens } from "../src/lib/tokens";
import { instrument, posthogSink, verifyModelFields, type Enricher } from "../src/lib/wideEvent";
import { schemaVersionOf } from "../src/config";
import { CLASSIFY_PROMPT_VERSION } from "../src/lib/schemas/classify";
import { promptVersionOf } from "../src/lib/versions";
import type { Stage } from "../src/lib/stages/types";
import type { LlmUsage } from "../src/lib/llm";
import { graphRows } from "../src/lib/refgraphRows";
import { internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { internalAction, type ActionCtx } from "./_generated/server";
import { convexEnv } from "./env";
import { fromWire } from "../src/lib/modelConfig";
import { errorCodeOf } from "../src/lib/scanFault";
import { isRecord } from "../src/lib/isRecord";
import { vExtractableDocType, vFormVariant } from "./schema";

type Rec = { guards: GuardResult[]; model?: string; promptVersion?: string; contextPath?: string; usage?: LlmUsage };

type JobScope = { tenantId: Id<"tenants">; jobId: Id<"jobs"> };

const CHECKPOINT_STAGES: readonly Stage[] = ["parse", "classify", "extract"];

const isCheckpoint = (name: Stage, out: unknown) => CHECKPOINT_STAGES.includes(name) && isRecord(out) && out["ok"] !== false;

async function step<T>(
  ctx: ActionCtx,
  name: Stage,
  { tenantId, jobId }: JobScope,
  run: (enrich: Enricher, rec: Rec) => Promise<T>,
): Promise<T> {
  const env = convexEnv();
  const stepRunId = await ctx.runMutation(internal.progress.startStep, { tenantId, jobId, step: name });
  const rec: Rec = { guards: [] };
  try {
    const out = await instrument(
      { event: "pipeline_step", requestId: crypto.randomUUID(), env },
      { step: name, job: { id: jobId } },
      posthogSink(env),
      async (enrich) => {
        const result = await run(enrich, rec);
        enrich({ guards: guardSummary(rec.guards), idempotency_key: `${jobId}:${name}` });
        return result;
      },
    );
    await ctx.runMutation(internal.progress.finishStep, {
      tenantId,
      stepRunId,
      outcome: "succeeded",
      guards: rec.guards,
      ...(rec.model ? { model: rec.model } : {}),
      ...(rec.promptVersion ? { promptVersion: rec.promptVersion } : {}),
      ...(rec.contextPath ? { contextPath: rec.contextPath } : {}),
      ...(rec.usage ? { usage: rec.usage } : {}),
      ...(isCheckpoint(name, out) ? { checkpoint: out } : {}),
    });
    return out;
  } catch (e) {
    const error = e instanceof Error ? e.message : String(e);
    const errorCode = errorCodeOf(error);
    await ctx.runMutation(internal.progress.finishStep, { tenantId, stepRunId, outcome: "failed", error, ...(errorCode ? { errorCode } : {}) }).catch(() => undefined);
    throw e;
  }
}

const llmFields = (model: string, u: LlmUsage, versions: { prompt: string; schema: number }) => ({
  llm: {
    model,
    prompt_version: versions.prompt,
    schema_version: versions.schema,
    prompt_tokens: u.promptTokens,
    completion_tokens: u.completionTokens,
    cached_tokens: u.cachedTokens,
    cost_usd: u.costUsd,
    cost_note: u.costNote,
  },
});

function parseDoc(doc: unknown): Record<string, unknown> {
  if (!isRecord(doc)) throw new Error("Extracted document is not an object.");
  return doc;
}

function llmClient() {
  const env = convexEnv();
  return openRouterClient(requireOpenRouterKey(env), fetch, openRouterBaseUrl(env));
}

export const scan = internalAction({
  args: { tenantId: v.id("tenants"), jobId: v.id("jobs") },
  handler: (ctx, { tenantId, jobId }): Promise<ScanOut> => step(ctx, "scan", { tenantId, jobId }, async (enrich) => {
    const job = await ctx.runQuery(internal.stages.getJob, { tenantId, jobId });
    if (!job) throw new Error("Job not found.");
    const settings = scanSettings(convexEnv());
    if (settings === "off" || job.parentDocumentId) {
      enrich({ scan: { verdict: job.parentDocumentId ? "parent_scanned" : "skipped" } });
      await ctx.runMutation(internal.stages.recordScan, { tenantId, jobId, event: "SCAN_CLEAN" });
      return { ok: true };
    }
    const blob = await ctx.storage.get(job.storageId);
    if (!blob) throw new Error("Stored file is missing.");
    await ctx.runMutation(internal.stages.resumeScan, { tenantId, jobId });
    const outcome = await scanFile(blob, { baseUrl: settings.url, apiKey: settings.apiKey });
    const decision = decideScan(outcome);
    enrich({
      scan: {
        verdict: decision.verdict,
        signature: outcome.status === "rejected" && outcome.reason === "infected" ? outcome.signature : null,
        detected_type: "detectedType" in outcome ? outcome.detectedType : null,
      },
    });
    await ctx.runMutation(internal.stages.recordScan, {
      tenantId,
      jobId,
      event: decision.event,
      ...(decision.message ? { message: decision.message } : {}),
    });
    if (decision.event === "SCAN_HOLD") throw new Error(`Malware scan on hold: ${decision.verdict}.`);
    return decision.event === "SCAN_CLEAN" ? { ok: true } : { ok: false, reason: decision.verdict };
  }),
});

export const parse = internalAction({
  args: { tenantId: v.id("tenants"), jobId: v.id("jobs") },
  handler: (ctx, { tenantId, jobId }): Promise<ParseOut> => step(ctx, "parse", { tenantId, jobId }, async (enrich) => {
    const job = await ctx.runQuery(internal.stages.getJob, { tenantId, jobId });
    if (!job) throw new Error("Job not found.");
    const docling = doclingConfig(convexEnv());
    if (job.parentDocumentId && job.pageRange) {
      const parentPages = await ctx.runQuery(internal.stages.getLayoutPages, { tenantId, jobId: job.parentDocumentId });
      const pages = pagesIn(parentPages, job.pageRange);
      await ctx.runMutation(internal.stages.savePages, { tenantId, jobId, pages });
      const footers = footersOfPages(pages);
      const childIssues = ocrIssues(pages, docling !== null);
      enrich({ doc: { page_count: pages.length }, parser: "parent_pages", ocr: ocrSummary(pages, docling !== null), packet: { parent_id: job.parentDocumentId, start: job.pageRange.start, end: job.pageRange.end } });
      return { pageCount: pages.length, ...(childIssues.length > 0 ? { issues: childIssues } : {}), split: { kind: "single" }, ...(footers ? { footers } : {}) };
    }
    const blob = await ctx.storage.get(job.storageId);
    if (!blob) throw new Error("Stored file is missing.");
    const data = new Uint8Array(await blob.arrayBuffer());
    const hidden = await findHiddenText(data.slice());
    const doc = docling ? cleanLayout(await parseWithDocling(data, docling)) : { pages: await parsePdf(data), tables: [], blocks: [] };
    const { pages, tables } = doc;
    await ctx.runMutation(internal.stages.savePages, { tenantId, jobId, pages: storedPages(doc) });
    const issues = [...parseStageIssues(hidden, pages), ...nullCellIssues(tables), ...ocrIssues(pages, docling !== null)];
    const split = planSplit(pages);
    enrich({
      doc: { page_count: pages.length, hidden_text_items: hidden.length, parse_issue_count: issues.length, table_count: tables.length, block_count: doc.blocks.length },
      parser: docling ? "docling" : "text_layer",
      ocr: ocrSummary(pages, docling !== null),
      split: { kind: split.kind, documents: split.kind === "packet" ? split.ranges.length : null },
    });
    return { pageCount: pages.length, issues, split, ...(doc.footers ? { footers: doc.footers } : {}) };
  }),
});

export const classify = internalAction({
  args: { tenantId: v.id("tenants"), jobId: v.id("jobs") },
  handler: (ctx, { tenantId, jobId }): Promise<ClassifyOut> => step(ctx, "classify", { tenantId, jobId }, async (enrich, rec) => {
    const job = await ctx.runQuery(internal.stages.getJob, { tenantId, jobId });
    const pages = await ctx.runQuery(internal.stages.getPages, { tenantId, jobId });
    const settings = fromWire(await ctx.runQuery(internal.modelConfig.get, { tenantId }));
    const out = await classifyStage(pages, llmClient(), { used: job?.usage ?? ZERO_USAGE, settings });
    enrich({ budget_halt: !out.ok });
    rec.guards.push(...(out.guards ?? []));
    if (out.usage) rec.usage = out.usage;
    const served = out.ok ? out.model : settings.models.classify;
    rec.model = served;
    rec.promptVersion = CLASSIFY_PROMPT_VERSION;
    enrich({ models: { classify: settings.models.classify, classify_served: served } });
    if (out.usage) enrich(llmFields(served, out.usage, { prompt: CLASSIFY_PROMPT_VERSION, schema: 0 }));
    if (out.ok) enrich({ doc: { type: out.classification.doc_type, confidence: out.classification.confidence } });
    return out;
  }),
});

export const evidence = internalAction({
  args: { tenantId: v.id("tenants"), jobId: v.id("jobs"), docType: vExtractableDocType },
  handler: (ctx, { tenantId, jobId, docType }): Promise<EvidenceOut> => step(ctx, "evidence", { tenantId, jobId }, async (enrich, rec) => {
    const pages = await ctx.runQuery(internal.stages.getPages, { tenantId, jobId });
    const settings = fromWire(await ctx.runQuery(internal.modelConfig.get, { tenantId }));
    const e = await buildEvidence(pages, docType, undefined, settings);
    const refs = graphRows(refGraphOfPages(pages));
    await ctx.runMutation(internal.references.replaceGraph, { tenantId, jobId, nodes: refs.nodes, edges: refs.edges });
    await ctx.runMutation(internal.stages.setStage, { tenantId, jobId, stage: "evidence" });
    rec.guards.push(...e.guards);
    rec.contextPath = e.strategy;
    enrich({
      doc: { type: docType },
      refs: { nodes: refs.nodes.length, edges: refs.edges.length, truncated: refs.truncated },
      evidence: { strategy: e.strategy, chars: e.text.length, issue_count: e.issues.length },
      context: {
        path: e.strategy,
        est_tokens: e.tokens,
        budget_tokens: e.budgetTokens,
        sections_included: e.sectionsIncluded,
        sections_total: e.sectionsTotal,
        pages_included: e.pagesIncluded,
      },
    });
    return {
      text: e.text,
      strategy: e.strategy,
      issues: e.issues,
      guards: e.guards,
      tokens: e.tokens,
      budgetTokens: e.budgetTokens,
      sectionsIncluded: e.sectionsIncluded,
      sectionsTotal: e.sectionsTotal,
    };
  }),
});

export const extract = internalAction({
  args: { tenantId: v.id("tenants"), jobId: v.id("jobs"), docType: vExtractableDocType, context: v.string(), formVariant: v.optional(vFormVariant) },
  handler: (ctx, { tenantId, jobId, docType, context, formVariant }): Promise<ExtractOut> => step(ctx, "extract", { tenantId, jobId }, async (enrich, rec) => {
    const job = await ctx.runQuery(internal.stages.getJob, { tenantId, jobId });
    const settings = fromWire(await ctx.runQuery(internal.modelConfig.get, { tenantId }));
    const out = await extractStage(context, docType, llmClient(), { used: job?.usage ?? ZERO_USAGE, settings, ...(formVariant ? { variant: formVariant } : {}) });
    const schemaVersion = schemaVersionOf(docType);
    enrich({ doc: { type: docType }, budget_halt: !out.ok, schema_version: schemaVersion, context: { est_tokens: estimateTokens(context) } });
    rec.guards.push(...(out.guards ?? []));
    const promptVersion = promptVersionOf(docType);
    const served = out.ok ? out.model : settings.models.extract;
    rec.model = served;
    rec.promptVersion = promptVersion;
    enrich({ models: { extract: settings.models.extract, extract_served: served } });
    if (out.usage) {
      rec.usage = out.usage;
      enrich(llmFields(served, out.usage, { prompt: promptVersion, schema: schemaVersion }));
    }
    if (out.ok) enrich({ validation_retries: out.validationRetries });
    return out;
  }),
});

export const verify = internalAction({
  args: { tenantId: v.id("tenants"), jobId: v.id("jobs"), docType: vExtractableDocType, doc: v.any(), context: v.string(), formVariant: v.optional(vFormVariant) },
  handler: (ctx, { tenantId, jobId, docType, doc, context, formVariant }): Promise<VerifyOut> => step(ctx, "verify", { tenantId, jobId }, async (enrich, rec) => {
    const job = await ctx.runQuery(internal.stages.getJob, { tenantId, jobId });
    const pages = await ctx.runQuery(internal.stages.getPages, { tenantId, jobId });
    const settings = fromWire(await ctx.runQuery(internal.modelConfig.get, { tenantId }));
    await ctx.runMutation(internal.stages.setStage, { tenantId, jobId, stage: "verify" });
    const out = await verifyWithCrossCheck({ docType, doc: parseDoc(doc), context, ...(formVariant ? { variant: formVariant } : {}) }, pages, llmClient(), { used: job?.usage ?? ZERO_USAGE, settings });
    rec.guards.push(...out.guards);
    enrich(verifyModelFields(settings.models.verify, out.crossCheck?.model ?? settings.models.verify));
    enrich({
      doc: { type: docType },
      validation: { issue_count: out.issues.length, issue_codes: [...new Set(out.issues.map((i) => i.code))] },
    });
    if (out.usage) {
      rec.usage = out.usage;
      rec.model = out.crossCheck?.model ?? settings.models.verify;
      rec.promptVersion = promptVersionOf(docType);
      enrich(llmFields(rec.model, out.usage, { prompt: rec.promptVersion, schema: schemaVersionOf(docType) }));
    }
    if (out.crossCheck) {
      enrich({ cross_check: { model: out.crossCheck.model, fields_checked: out.crossCheck.checked, disagreements: out.crossCheck.disagreements } });
    }
    return out;
  }),
});
