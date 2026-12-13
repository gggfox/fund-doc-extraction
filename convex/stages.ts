import { v } from "convex/values";
import { CONFIG, schemaVersionOf } from "../src/config";
import type { Stage } from "../src/lib/stages/types";
import { ZERO_USAGE } from "../src/lib/llm";
import { evaluateStage } from "../src/lib/stages/logic";
import { collectFields, fieldGuards } from "../src/lib/verify";
import { guard, type GuardResult } from "../src/lib/guards";
import { runStartMs } from "../src/lib/costRollup";
import { runKey } from "../src/lib/runKey";
import { promptVersionOf, runHashes } from "../src/lib/versions";
import { reviewStatus } from "../src/lib/review";
import { parseIssues, type Issue } from "../src/lib/types";
import { convexEnv } from "./env";
import { buildEvent, instrument, type Enricher, type WideEvent } from "../src/lib/wideEvent";
import { internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import { tenantInternalMutation, tenantInternalQuery, type TenantMutationCtx } from "./lib/guard";
import { classifyWideFields } from "../src/lib/evalConfusion";
import { queueDepthFields } from "../src/lib/queue";
import { activeSummary } from "./queue";
import { canDocEvent } from "../src/lib/docStatus";
import { packetChildren, sendDocEvent, syncPacket } from "./docStatus";
import { childFilename, childKey, missingRanges, rerunnableChildren } from "../src/lib/packet";
import { blocksOfPages, findEvidenceBox, layoutPage } from "../src/lib/pageLayout";
import { reprocessJob } from "./reprocess";
import { vBlock, vFormVariant, vPageRange, vTable } from "./schema";
import { startProcessing } from "./workflow";
import { NO_WORKFLOW, beginStep, endStep, failRunningSteps } from "./progress";
import { errorCodeOf } from "../src/lib/scanFault";
import { readModelSettings } from "./modelConfig";
import type { ModelSet } from "../src/lib/modelConfig";

const schedule = (ctx: TenantMutationCtx) => async (event: WideEvent): Promise<void> => {
  await ctx.scheduler.runAfter(0, internal.events.emit, { event });
};

function mutationStep<T>(
  ctx: TenantMutationCtx,
  name: Stage,
  jobId: Id<"jobs">,
  run: (enrich: Enricher, guards: GuardResult[]) => Promise<T>,
): Promise<T> {
  const guards: GuardResult[] = [];
  return instrument(
    { event: "pipeline_step", requestId: `${jobId}:${name}`, env: convexEnv() },
    { step: name, job: { id: jobId } },
    schedule(ctx),
    async (enrich) => {
      const stepRunId = await beginStep(ctx, jobId, name);
      const out = await run(enrich, guards);
      await endStep(ctx, stepRunId, "succeeded", { guards });
      return out;
    },
  );
}

export const ingest = tenantInternalMutation({
  args: { jobId: v.id("jobs") },
  handler: (ctx, { jobId }) => mutationStep(ctx, "ingest", jobId, async (enrich) => {
    const job = await ctx.db.get(jobId);
    if (!job) throw new Error("Job not found.");
    const meta = await ctx.db.system.get("_storage", job.storageId);
    if (!meta) throw new Error("Stored file is missing.");
    if (meta.size > CONFIG.limits.maxFileBytes) throw new Error("File is too large.");
    if (meta.contentType !== "application/pdf") throw new Error("Only PDF files are allowed.");
    enrich({ doc: { size_bytes: meta.size }, queue: queueDepthFields(await activeSummary(ctx)) });
    await sendDocEvent(ctx, jobId, { type: "INGESTED" });
    await ctx.db.patch(jobId, { stage: "ingest", error: undefined, errorCode: undefined });
  }),
});

export const recordScan = tenantInternalMutation({
  args: {
    jobId: v.id("jobs"),
    event: v.union(v.literal("SCAN_CLEAN"), v.literal("SCAN_HOLD"), v.literal("QUARANTINE")),
    message: v.optional(v.string()),
  },
  handler: async (ctx, { jobId, event, message }) => {
    await sendDocEvent(ctx, jobId, { type: event });
    if (message) await ctx.db.patch(jobId, { error: message });
    await ctx.db.patch(jobId, { stage: "scan" });
  },
});

export const resumeScan = tenantInternalMutation({
  args: { jobId: v.id("jobs") },
  handler: async (ctx, { jobId }) => {
    const job = await ctx.db.get(jobId);
    if (job && canDocEvent(job.status, { type: "SCAN_RETRY" })) {
      await sendDocEvent(ctx, jobId, { type: "SCAN_RETRY" });
    }
  },
});

export const advance = tenantInternalMutation({
  args: { jobId: v.id("jobs"), event: v.union(v.literal("PARSED"), v.literal("CLASSIFIED"), v.literal("EXTRACTED")) },
  handler: async (ctx, { jobId, event }) => {
    await sendDocEvent(ctx, jobId, { type: event });
  },
});

export const splitPacket = tenantInternalMutation({
  args: { jobId: v.id("jobs"), ranges: v.array(vPageRange) },
  handler: async (ctx, { jobId, ranges }): Promise<{ children: Id<"jobs">[] }> => {
    const job = await ctx.db.get(jobId);
    if (!job) throw new Error("Job not found.");
    if (job.parentDocumentId) throw new Error("A child document cannot be split again.");
    if (ranges.length > CONFIG.limits.maxPacketDocuments) throw new Error("Too many documents in the packet.");
    const existing = await packetChildren(ctx, jobId);
    const created: Id<"jobs">[] = [];
    let rerun = 0;
    for (const pick of rerunnableChildren(existing, ranges)) {
      const child = existing.find((c) => c._id === pick._id);
      if (child && (await reprocessJob(ctx, child, pick.event)).started) rerun += 1;
    }
    for (const range of missingRanges(existing.map((c) => c.pageRange), ranges)) {
      const childId = await ctx.db.insert("jobs", {
        tenantId: ctx.tenantId,
        storageId: job.storageId,
        filename: childFilename(job.filename, range),
        sha256: childKey(job.sha256, range),
        status: "uploaded",
        parentDocumentId: jobId,
        pageRange: range,
      });
      await startProcessing(ctx, childId);
      created.push(childId);
    }
    if (canDocEvent(job.status, { type: "SPLIT" })) await sendDocEvent(ctx, jobId, { type: "SPLIT" });
    await ctx.db.patch(jobId, { stage: "split" });
    await syncPacket(ctx, jobId);
    const children = [...existing.map((c) => c._id), ...created];
    const event = buildEvent(
      { event: "packet_split", requestId: `${jobId}:split`, env: convexEnv(), startMs: job._creationTime, nowMs: Date.now },
      {
        job: { id: jobId },
        packet: { documents: ranges.length, created: created.length, reused: existing.length, rerun, page_count: job.pageCount ?? 0 },
      },
    );
    await ctx.scheduler.runAfter(0, internal.events.emit, { event });
    return { children };
  },
});

export const setStage = tenantInternalMutation({
  args: { jobId: v.id("jobs"), stage: v.string() },
  handler: async (ctx, { jobId, stage }) => ctx.db.patch(jobId, { stage }),
});

export const getJob = tenantInternalQuery({
  args: { jobId: v.id("jobs") },
  handler: async (ctx, { jobId }) => ctx.db.get(jobId),
});

export const getPages = tenantInternalQuery({
  args: { jobId: v.id("jobs") },
  handler: async (ctx, { jobId }) => {
    const rows = await ctx.db
      .query("pages")
      .withIndex("by_tenant_job", (q) => q.eq("tenantId", ctx.tenantId).eq("jobId", jobId))
      .take(CONFIG.limits.maxPages);
    return rows.map((r) => ({ page: r.page, text: r.text })).sort((a, b) => a.page - b.page);
  },
});

export const getLayoutPages = tenantInternalQuery({
  args: { jobId: v.id("jobs") },
  handler: async (ctx, { jobId }) => {
    const rows = await ctx.db
      .query("pages")
      .withIndex("by_tenant_job", (q) => q.eq("tenantId", ctx.tenantId).eq("jobId", jobId))
      .take(CONFIG.limits.maxPages);
    return rows.map(layoutPage).sort((a, b) => a.page - b.page);
  },
});

export const savePages = tenantInternalMutation({
  args: {
    jobId: v.id("jobs"),
    pages: v.array(
      v.object({
        page: v.number(),
        text: v.string(),
        width: v.optional(v.number()),
        height: v.optional(v.number()),
        blocks: v.optional(v.array(vBlock)),
        tables: v.optional(v.array(vTable)),
        footers: v.optional(v.array(v.string())),
        scanned: v.optional(v.boolean()),
        ocrConfidence: v.optional(v.number()),
      }),
    ),
  },
  handler: async (ctx, { jobId, pages }) => {
    if (pages.length > CONFIG.limits.maxPages) throw new Error("Too many pages.");
    const old = await ctx.db
      .query("pages")
      .withIndex("by_tenant_job", (q) => q.eq("tenantId", ctx.tenantId).eq("jobId", jobId))
      .take(CONFIG.limits.maxPages);
    for (const row of old) await ctx.db.delete(row._id);
    for (const p of pages) await ctx.db.insert("pages", { tenantId: ctx.tenantId, jobId, ...p });
    await ctx.db.patch(jobId, { pageCount: pages.length, stage: "parse" });
  },
});

export const review = tenantInternalMutation({
  args: { jobId: v.id("jobs"), issues: v.any() },
  handler: (ctx, { jobId, issues }) => mutationStep(ctx, "review", jobId, async (enrich) => {
    const list = parseIssues(issues);
    const status = reviewStatus(list);
    enrich({ review: { status, issue_count: list.length } });
    await sendDocEvent(ctx, jobId, { type: "REVIEWED", issueCount: list.length });
    await ctx.db.patch(jobId, { stage: "review" });
    return { status };
  }),
});

async function insertFieldEvidence(
  ctx: TenantMutationCtx,
  { runId, jobId, fields, issues }: { runId: Id<"extractionRuns">; jobId: Id<"jobs">; fields: unknown; issues: Issue[] },
): Promise<number> {
  const rows = collectFields(fields ?? {}).slice(0, CONFIG.limits.maxEvidenceRows);
  const pages = await ctx.db
    .query("pages")
    .withIndex("by_tenant_job", (q) => q.eq("tenantId", ctx.tenantId).eq("jobId", jobId))
    .take(CONFIG.limits.maxPages);
  const blocks = blocksOfPages(pages);
  for (const [path, f] of rows) {
    const bbox = f.evidence ? findEvidenceBox(blocks, f.evidence) : null;
    await ctx.db.insert("fieldEvidence", {
      tenantId: ctx.tenantId,
      runId,
      jobId,
      path,
      value: f.value,
      status: f.status,
      ...(f.evidence ? { quote: f.evidence.quote, page: f.evidence.page } : {}),
      ...(bbox ? { bbox } : {}),
      confidence: f.confidence,
      guards: fieldGuards(path, issues),
    });
  }
  return rows.length;
}

async function usedModels(ctx: TenantMutationCtx, job: Doc<"jobs">): Promise<ModelSet> {
  const current = (await readModelSettings(ctx)).models;
  const rows = await ctx.db
    .query("stepRuns")
    .withIndex("by_tenant_job_step", (q) => q.eq("tenantId", ctx.tenantId).eq("jobId", job._id).eq("workflowId", job.workflowId ?? NO_WORKFLOW))
    .take(CONFIG.limits.maxStepRows);
  const used = (step: "classify" | "extract" | "verify") => rows.find((r) => r.step === step && r.state === "succeeded")?.model;
  return { classify: used("classify") ?? current.classify, extract: used("extract") ?? current.extract, verify: used("verify") ?? current.verify };
}

async function runStart(ctx: TenantMutationCtx, job: Doc<"jobs">): Promise<number | null> {
  const rows = await ctx.db
    .query("stepRuns")
    .withIndex("by_tenant_job_step", (q) => q.eq("tenantId", ctx.tenantId).eq("jobId", job._id).eq("workflowId", job.workflowId ?? NO_WORKFLOW))
    .take(CONFIG.limits.maxStepRows);
  return runStartMs(rows.map((r) => r.startedAt));
}

export const store = tenantInternalMutation({
  args: {
    jobId: v.id("jobs"),
    docType: v.string(),
    classification: v.any(),
    fields: v.any(),
    issues: v.any(),
    status: v.union(v.literal("complete"), v.literal("needs_review")),
    validationRetries: v.number(),
    formVariant: v.optional(vFormVariant),
  },
  handler: (ctx, { jobId, validationRetries, formVariant, ...result }) => mutationStep(ctx, "store", jobId, async (enrich, guards) => {
    const job = await ctx.db.get(jobId);
    if (!job) throw new Error("Job not found.");
    const issues = parseIssues(result.issues);
    const models = await usedModels(ctx, job);
    const startedMs = await runStart(ctx, job);
    const latencyMs = startedMs === null ? null : Math.max(0, Date.now() - startedMs);
    const idempotencyKey = runKey(job.sha256, result.docType, models);
    const prior = await ctx.db
      .query("extractionRuns")
      .withIndex("by_tenant_idempotency_key", (q) => q.eq("tenantId", ctx.tenantId).eq("idempotencyKey", idempotencyKey))
      .first();
    if (prior) {
      guards.push(guard("idempotent_hit", true, "A run exists for this file, prompt version, schema version and models."));
      enrich({ run: { id: prior._id, idempotent_hit: true } });
      return { runId: prior._id };
    }
    const runId = await ctx.db.insert("extractionRuns", {
      tenantId: ctx.tenantId,
      idempotencyKey,
      jobId,
      docType: result.docType,
      promptVersion: promptVersionOf(result.docType),
      schemaVersion: schemaVersionOf(result.docType),
      ...runHashes(result.docType),
      models,
      status: result.status,
      classification: result.classification,
      fields: result.fields,
      issues: result.issues,
      usage: job.usage ?? ZERO_USAGE,
      validationRetries,
      ...(latencyMs === null ? {} : { latencyMs }),
      ...(formVariant ? { formVariant } : {}),
    });
    const evidenceRows = await insertFieldEvidence(ctx, { runId, jobId, fields: result.fields, issues });
    await ctx.db.patch(jobId, {
      docType: result.docType,
      classification: result.classification,
      fields: result.fields,
      issues: result.issues,
      stage: "store",
      latestRunId: runId,
      error: undefined,
      formVariant,
    });
    const usage = job.usage ?? ZERO_USAGE;
    const schemaVersion = schemaVersionOf(result.docType);
    enrich({ run: { id: runId }, field_evidence_rows: evidenceRows });
    const run = buildEvent(
      {
        event: "document_run",
        requestId: `${jobId}:run`,
        env: convexEnv(),
        startMs: startedMs ?? job._creationTime,
        nowMs: Date.now,
      },
      {
        job: { id: jobId, parent_id: job.parentDocumentId ?? null },
        run: { id: runId },
        doc: { type: result.docType, page_count: job.pageCount ?? 0, form_variant: formVariant ?? null },
        status: result.status,
        auto_approved: result.status === "complete",
        schema_version: schemaVersion,
        models,
        llm: {
          prompt_tokens: usage.promptTokens,
          completion_tokens: usage.completionTokens,
          cached_tokens: usage.cachedTokens,
          cost_usd: usage.costUsd,
        },
        classify: classifyWideFields(result.classification, issues.map((i) => i.code)),
        latency_ms: latencyMs,
        validation_retries: validationRetries,
        validation: { issue_count: issues.length, issue_codes: [...new Set(issues.map((i) => i.code))] },
      },
    );
    await ctx.scheduler.runAfter(0, internal.events.emit, { event: run });
    return { runId };
  }),
});

export const evaluate = tenantInternalMutation({
  args: { jobId: v.id("jobs"), runId: v.id("extractionRuns") },
  handler: (ctx, { jobId, runId }) => mutationStep(ctx, "evaluate", jobId, async (enrich) => {
    const job = await ctx.db.get(jobId);
    const run = await ctx.db.get(runId);
    if (!job || !run) return null;
    const cases = await ctx.db
      .query("evalCases")
      .withIndex("by_tenant_sha256", (q) => q.eq("tenantId", ctx.tenantId).eq("sha256", job.sha256))
      .take(CONFIG.limits.maxEvalCasesPerDoc);
    const score = evaluateStage(run.fields, cases.filter((c) => c.docType === run.docType));
    enrich({ eval: { checked: score?.checked ?? 0, correct: score?.correct ?? 0 } });
    await ctx.db.patch(jobId, { stage: "evaluate", ...(score ? { evalScore: score } : {}) });
    return score;
  }),
});

async function scanErrorCode(ctx: TenantMutationCtx, job: Doc<"jobs">): Promise<string | undefined> {
  const rows = await ctx.db
    .query("stepRuns")
    .withIndex("by_tenant_job_step", (q) => q.eq("tenantId", ctx.tenantId).eq("jobId", job._id).eq("workflowId", job.workflowId ?? NO_WORKFLOW).eq("step", "scan"))
    .take(1);
  return rows[0]?.errorCode;
}

async function failureStartMs(ctx: TenantMutationCtx, job: Doc<"jobs"> | null): Promise<number> {
  if (!job) return Date.now();
  return (await runStart(ctx, job)) ?? job._creationTime;
}

export const markFailed = tenantInternalMutation({
  args: { jobId: v.id("jobs"), error: v.string() },
  handler: async (ctx, { jobId, error }) => {
    const job = await ctx.db.get(jobId);
    const held = job?.status === "scan_hold";
    const final = held ? "quarantined" : "failed";
    const next = held ? "QUARANTINE" : "FAIL";
    if (job && canDocEvent(job.status, { type: next })) await sendDocEvent(ctx, jobId, { type: next });
    const text = held ? "Quarantined: the malware scanner was unavailable." : error;
    const errorCode = held ? (errorCodeOf(error) ?? (await scanErrorCode(ctx, job))) : undefined;
    await ctx.db.patch(jobId, { error: text.slice(0, CONFIG.limits.eventErrorChars), ...(errorCode ? { errorCode } : {}) });
    await failRunningSteps(ctx, jobId, error);
    const event = buildEvent(
      {
        event: "document_run",
        requestId: `${jobId}:run`,
        env: convexEnv(),
        startMs: await failureStartMs(ctx, job),
        nowMs: Date.now,
      },
      { job: { id: jobId }, status: final, stage: job?.stage ?? null },
      new Error(error),
    );
    await ctx.scheduler.runAfter(0, internal.events.emit, { event });
  },
});
