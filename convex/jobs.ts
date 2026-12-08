import { v } from "convex/values";
import { CONFIG } from "../src/config";
import { internal } from "./_generated/api";
import { internalMutation, mutation, query } from "./_generated/server";

export const generateUploadUrl = mutation({
  args: {},
  handler: async (ctx) => ctx.storage.generateUploadUrl(),
});

export const register = mutation({
  args: { storageId: v.id("_storage"), filename: v.string() },
  handler: async (ctx, { storageId, filename }) => {
    const meta = await ctx.db.system.get("_storage", storageId);
    if (!meta) throw new Error("File not found.");
    const reject = async (message: string) => {
      await ctx.storage.delete(storageId);
      throw new Error(message);
    };
    if (meta.size > CONFIG.limits.maxFileBytes) return reject("File is too large.");
    if (meta.contentType !== "application/pdf") return reject("Only PDF files are allowed.");

    const existing = await ctx.db
      .query("jobs")
      .withIndex("by_sha256", (q) => q.eq("sha256", meta.sha256))
      .first();
    if (existing) {
      await ctx.storage.delete(storageId);
      return { jobId: existing._id, deduped: true };
    }
    const jobId = await ctx.db.insert("jobs", {
      storageId,
      filename: filename.slice(0, 200),
      sha256: meta.sha256,
      status: "queued",
      attempts: 0,
    });
    await ctx.scheduler.runAfter(0, internal.pipeline.run, { jobId });
    return { jobId, deduped: false };
  },
});

export const get = query({
  args: { jobId: v.id("jobs") },
  handler: async (ctx, { jobId }) => ctx.db.get(jobId),
});

export const list = query({
  args: {},
  handler: async (ctx) => ctx.db.query("jobs").order("desc").take(CONFIG.limits.listJobs),
});

export const start = internalMutation({
  args: { jobId: v.id("jobs") },
  handler: async (ctx, { jobId }) => {
    const job = await ctx.db.get(jobId);
    if (!job || job.status === "complete" || job.status === "needs_review" || job.status === "failed") {
      return null;
    }
    await ctx.db.patch(jobId, { status: "running", attempts: job.attempts + 1 });
    return { storageId: job.storageId };
  },
});

export const finish = internalMutation({
  args: {
    jobId: v.id("jobs"),
    status: v.union(v.literal("complete"), v.literal("needs_review")),
    docType: v.string(),
    classification: v.any(),
    fields: v.any(),
    issues: v.any(),
    pageCount: v.number(),
  },
  handler: async (ctx, { jobId, ...result }) => {
    await ctx.db.patch(jobId, { ...result, error: undefined });
  },
});

export const fail = internalMutation({
  args: { jobId: v.id("jobs"), error: v.string() },
  handler: async (ctx, { jobId, error }) => {
    const job = await ctx.db.get(jobId);
    if (!job) return;
    const { jobMaxAttempts, jobRetryBaseMs } = CONFIG.limits;
    if (job.attempts < jobMaxAttempts) {
      await ctx.db.patch(jobId, { status: "queued", error: error.slice(0, 500) });
      await ctx.scheduler.runAfter(jobRetryBaseMs * 2 ** (job.attempts - 1), internal.pipeline.run, { jobId });
    } else {
      await ctx.db.patch(jobId, { status: "failed", error: error.slice(0, 500) });
    }
  },
});
