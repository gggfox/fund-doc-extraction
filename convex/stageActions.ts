"use node";
import { v } from "convex/values";
import { doclingConfig, requireOpenRouterKey, scanSettings } from "../src/lib/env";
import { decideScan, scanFile } from "../src/lib/scan";
import { openRouterClient, ZERO_USAGE } from "../src/lib/llm";
import { parseWithDocling } from "../src/lib/docling";
import { parsePdf } from "../src/lib/parse";
import { buildEvidence } from "../src/lib/stages/evidence";
import { classifyStage, extractStage, verifyStage } from "../src/lib/stages/logic";
import type { ClassifyOut, EvidenceOut, ExtractOut, ParseOut, ScanOut, VerifyOut } from "../src/lib/stages/types";
import type { DocType } from "../src/lib/types";
import { instrument, posthogSink, type Enricher } from "../src/lib/wideEvent";
import { CONFIG } from "../src/config";
import type { Stage } from "../src/lib/stages/types";
import type { LlmUsage } from "../src/lib/llm";
import { internal } from "./_generated/api";
import { internalAction } from "./_generated/server";
import { convexEnv } from "./env";

function step<T>(name: Stage, jobId: string, run: (enrich: Enricher) => Promise<T>): Promise<T> {
  const env = convexEnv();
  return instrument(
    { event: "pipeline_step", requestId: crypto.randomUUID(), env },
    { step: name, job: { id: jobId } },
    posthogSink(env),
    run,
  );
}

const schemaVersions: Record<string, number> = CONFIG.versions.schema;

const llmFields = (model: string, u: LlmUsage) => ({
  llm: {
    model,
    prompt_tokens: u.promptTokens,
    completion_tokens: u.completionTokens,
    cached_tokens: u.cachedTokens,
    cost_usd: u.costUsd,
  },
});

function llmClient() {
  return openRouterClient(requireOpenRouterKey(convexEnv()));
}

export const scan = internalAction({
  args: { jobId: v.id("jobs") },
  handler: (ctx, { jobId }): Promise<ScanOut> => step("scan", jobId, async (enrich) => {
    const settings = scanSettings(convexEnv());
    if (settings === "off") {
      enrich({ scan: { verdict: "skipped" } });
      await ctx.runMutation(internal.stages.recordScan, { jobId, event: "SCAN_CLEAN" });
      return { ok: true };
    }
    const job = await ctx.runQuery(internal.stages.getJob, { jobId });
    if (!job) throw new Error("Job not found.");
    const blob = await ctx.storage.get(job.storageId);
    if (!blob) throw new Error("Stored file is missing.");
    await ctx.runMutation(internal.stages.resumeScan, { jobId });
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
      jobId,
      event: decision.event,
      ...(decision.message ? { message: decision.message } : {}),
    });
    if (decision.event === "SCAN_HOLD") throw new Error(`Malware scan on hold: ${decision.verdict}.`);
    return decision.event === "SCAN_CLEAN" ? { ok: true } : { ok: false, reason: decision.verdict };
  }),
});

export const parse = internalAction({
  args: { jobId: v.id("jobs") },
  handler: (ctx, { jobId }): Promise<ParseOut> => step("parse", jobId, async (enrich) => {
    const job = await ctx.runQuery(internal.stages.getJob, { jobId });
    if (!job) throw new Error("Job not found.");
    const blob = await ctx.storage.get(job.storageId);
    if (!blob) throw new Error("Stored file is missing.");
    const docling = doclingConfig(convexEnv());
    const data = new Uint8Array(await blob.arrayBuffer());
    const pages = docling ? await parseWithDocling(data, docling) : await parsePdf(data);
    await ctx.runMutation(internal.stages.savePages, { jobId, pages });
    enrich({ doc: { page_count: pages.length }, parser: docling ? "docling" : "text_layer" });
    return { pageCount: pages.length };
  }),
});

export const classify = internalAction({
  args: { jobId: v.id("jobs") },
  handler: (ctx, { jobId }): Promise<ClassifyOut> => step("classify", jobId, async (enrich) => {
    const job = await ctx.runQuery(internal.stages.getJob, { jobId });
    const pages = await ctx.runQuery(internal.stages.getPages, { jobId });
    const out = await classifyStage(pages, llmClient(), job?.usage ?? ZERO_USAGE);
    enrich({ budget_halt: !out.ok });
    if (out.ok) {
      enrich({ ...llmFields(CONFIG.models.classify, out.usage), doc: { type: out.classification.doc_type, confidence: out.classification.confidence } });
      await ctx.runMutation(internal.stages.addUsage, { jobId, usage: out.usage, stage: "classify" });
    }
    return out;
  }),
});

export const evidence = internalAction({
  args: { jobId: v.id("jobs"), docType: v.string() },
  handler: (ctx, { jobId, docType }): Promise<EvidenceOut> => step("evidence", jobId, async (enrich) => {
    const pages = await ctx.runQuery(internal.stages.getPages, { jobId });
    const e = await buildEvidence(pages, docType as DocType);
    await ctx.runMutation(internal.stages.setStage, { jobId, stage: "evidence" });
    enrich({ doc: { type: docType }, evidence: { strategy: e.strategy, chars: e.text.length, issue_count: e.issues.length } });
    return { text: e.text, strategy: e.strategy, issues: e.issues };
  }),
});

export const extract = internalAction({
  args: { jobId: v.id("jobs"), docType: v.string(), context: v.string() },
  handler: (ctx, { jobId, docType, context }): Promise<ExtractOut> => step("extract", jobId, async (enrich) => {
    const job = await ctx.runQuery(internal.stages.getJob, { jobId });
    const out = await extractStage(context, docType as Exclude<DocType, "other">, llmClient(), job?.usage ?? ZERO_USAGE);
    enrich({ doc: { type: docType }, budget_halt: !out.ok, schema_version: schemaVersions[docType] ?? 0 });
    if (out.ok) {
      enrich({ ...llmFields(CONFIG.models.extract, out.usage), validation_retries: out.validationRetries });
      await ctx.runMutation(internal.stages.addUsage, { jobId, usage: out.usage, stage: "extract" });
    }
    return out;
  }),
});

export const verify = internalAction({
  args: { jobId: v.id("jobs"), docType: v.string(), doc: v.any() },
  handler: (ctx, { jobId, docType, doc }): Promise<VerifyOut> => step("verify", jobId, async (enrich) => {
    const pages = await ctx.runQuery(internal.stages.getPages, { jobId });
    await ctx.runMutation(internal.stages.setStage, { jobId, stage: "verify" });
    const out = verifyStage(docType as Exclude<DocType, "other">, doc, pages);
    enrich({
      doc: { type: docType },
      validation: { issue_count: out.issues.length, issue_codes: [...new Set(out.issues.map((i) => i.code))] },
    });
    return out;
  }),
});
