import { v } from "convex/values";
import { CONFIG } from "../src/config";
import { mutation, query } from "./_generated/server";
import { runKey } from "../src/lib/runKey";
import { readModelSettings } from "./modelConfig";
import { sendDocEvent } from "./docStatus";
import { startProcessing } from "./workflow";

export const generateUploadUrl = mutation({
  args: {},
  handler: async (ctx) => ctx.storage.generateUploadUrl(),
});

export const register = mutation({
  args: {
    storageId: v.id("_storage"),
    filename: v.string(),
    parentDocumentId: v.optional(v.id("jobs")),
  },
  handler: async (ctx, { storageId, filename, parentDocumentId }) => {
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
      await ctx.db.patch(existing._id, { dedupeHits: (existing.dedupeHits ?? 0) + 1 });
      return { jobId: existing._id, deduped: true };
    }
    const jobId = await ctx.db.insert("jobs", {
      storageId,
      filename: filename.slice(0, 200),
      sha256: meta.sha256,
      status: "uploaded",
      ...(parentDocumentId ? { parentDocumentId } : {}),
    });
    await startProcessing(ctx, jobId);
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

export const reprocess = mutation({
  args: { jobId: v.id("jobs") },
  handler: async (ctx, { jobId }) => {
    const job = await ctx.db.get(jobId);
    if (!job) throw new Error("Job not found.");
    const latest = job.latestRunId ? await ctx.db.get(job.latestRunId) : null;
    if (latest && job.status !== "failed" && latest.idempotencyKey === runKey(job.sha256, latest.docType, (await readModelSettings(ctx)).models)) {
      return { started: false, reason: "same_versions" as const };
    }
    await sendDocEvent(ctx, jobId, { type: job.status === "failed" ? "RETRY" : "RERUN" });
    await startProcessing(ctx, jobId);
    return { started: true, reason: null };
  },
});
