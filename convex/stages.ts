import { v } from "convex/values";
import { CONFIG } from "../src/config";
import { evaluateStage } from "../src/lib/stages/logic";
import { collectFields } from "../src/lib/verify";
import { reviewStatus } from "../src/lib/review";
import type { Issue } from "../src/lib/types";
import { internalMutation, internalQuery } from "./_generated/server";
import { vUsage } from "./schema";

export const ingest = internalMutation({
  args: { jobId: v.id("jobs") },
  handler: async (ctx, { jobId }) => {
    const job = await ctx.db.get(jobId);
    if (!job) throw new Error("Job not found.");
    const meta = await ctx.db.system.get("_storage", job.storageId);
    if (!meta) throw new Error("Stored file is missing.");
    if (meta.size > CONFIG.limits.maxFileBytes) throw new Error("File is too large.");
    if (meta.contentType !== "application/pdf") throw new Error("Only PDF files are allowed.");
    await ctx.db.patch(jobId, { status: "running", stage: "ingest", error: undefined });
  },
});

export const setStage = internalMutation({
  args: { jobId: v.id("jobs"), stage: v.string() },
  handler: async (ctx, { jobId, stage }) => ctx.db.patch(jobId, { stage }),
});

export const getJob = internalQuery({
  args: { jobId: v.id("jobs") },
  handler: async (ctx, { jobId }) => ctx.db.get(jobId),
});

export const getPages = internalQuery({
  args: { jobId: v.id("jobs") },
  handler: async (ctx, { jobId }) => {
    const rows = await ctx.db
      .query("pages")
      .withIndex("by_job", (q) => q.eq("jobId", jobId))
      .take(CONFIG.limits.maxPages);
    return rows.map((r) => ({ page: r.page, text: r.text })).sort((a, b) => a.page - b.page);
  },
});

export const savePages = internalMutation({
  args: {
    jobId: v.id("jobs"),
    pages: v.array(v.object({ page: v.number(), text: v.string() })),
  },
  handler: async (ctx, { jobId, pages }) => {
    if (pages.length > CONFIG.limits.maxPages) throw new Error("Too many pages.");
    const old = await ctx.db
      .query("pages")
      .withIndex("by_job", (q) => q.eq("jobId", jobId))
      .take(CONFIG.limits.maxPages);
    for (const row of old) await ctx.db.delete(row._id);
    for (const p of pages) await ctx.db.insert("pages", { jobId, ...p });
    await ctx.db.patch(jobId, { pageCount: pages.length, stage: "parse" });
  },
});

export const addUsage = internalMutation({
  args: { jobId: v.id("jobs"), usage: vUsage, stage: v.string() },
  handler: async (ctx, { jobId, usage, stage }) => {
    const job = await ctx.db.get(jobId);
    if (!job) return;
    const prev = job.usage ?? { promptTokens: 0, completionTokens: 0, costUsd: 0 };
    await ctx.db.patch(jobId, {
      stage,
      usage: {
        promptTokens: prev.promptTokens + usage.promptTokens,
        completionTokens: prev.completionTokens + usage.completionTokens,
        costUsd: prev.costUsd + usage.costUsd,
      },
    });
  },
});

export const review = internalMutation({
  args: { jobId: v.id("jobs"), issues: v.any() },
  handler: async (ctx, { jobId, issues }) => {
    const status = reviewStatus(issues as Issue[]);
    await ctx.db.patch(jobId, { stage: "review", status });
    return { status };
  },
});

export const store = internalMutation({
  args: {
    jobId: v.id("jobs"),
    docType: v.string(),
    classification: v.any(),
    fields: v.any(),
    issues: v.any(),
    status: v.union(v.literal("complete"), v.literal("needs_review")),
    validationRetries: v.number(),
  },
  handler: async (ctx, { jobId, validationRetries, ...result }) => {
    const job = await ctx.db.get(jobId);
    if (!job) throw new Error("Job not found.");
    const schemaVersions = CONFIG.versions.schema as Record<string, number>;
    const runId = await ctx.db.insert("extractionRuns", {
      jobId,
      docType: result.docType,
      promptVersion: CONFIG.versions.prompt,
      schemaVersion: schemaVersions[result.docType] ?? 0,
      models: CONFIG.models,
      status: result.status,
      classification: result.classification,
      fields: result.fields,
      issues: result.issues,
      usage: job.usage ?? { promptTokens: 0, completionTokens: 0, costUsd: 0 },
      validationRetries,
    });
    const rows = collectFields(result.fields ?? {}).slice(0, CONFIG.limits.maxEvidenceRows);
    for (const [path, f] of rows) {
      await ctx.db.insert("fieldEvidence", {
        runId,
        jobId,
        path,
        value: f.value,
        status: f.status,
        quote: f.evidence?.quote,
        page: f.evidence?.page,
        confidence: f.confidence,
      });
    }
    await ctx.db.patch(jobId, { ...result, stage: "store", latestRunId: runId, error: undefined });
    return { runId };
  },
});

export const evaluate = internalMutation({
  args: { jobId: v.id("jobs"), runId: v.id("extractionRuns") },
  handler: async (ctx, { jobId, runId }) => {
    const job = await ctx.db.get(jobId);
    const run = await ctx.db.get(runId);
    if (!job || !run) return null;
    const cases = await ctx.db
      .query("evalCases")
      .withIndex("by_sha256", (q) => q.eq("sha256", job.sha256))
      .take(CONFIG.limits.maxEvalCasesPerDoc);
    const score = evaluateStage(run.fields, cases.filter((c) => c.docType === run.docType));
    await ctx.db.patch(jobId, { stage: "evaluate", evalScore: score ?? undefined });
    return score;
  },
});

export const markFailed = internalMutation({
  args: { jobId: v.id("jobs"), error: v.string() },
  handler: async (ctx, { jobId, error }) => {
    await ctx.db.patch(jobId, { status: "failed", error: error.slice(0, 500) });
  },
});
