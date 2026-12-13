import { v } from "convex/values";
import { CONFIG } from "../src/config";
import { canRescan } from "../src/lib/scanFault";
import { memberMutation, memberQuery } from "./lib/guard";
import { reprocessJob } from "./reprocess";
import { startProcessing } from "./workflow";

export const generateUploadUrl = memberMutation({
  args: {},
  handler: async (ctx) => ctx.storage.generateUploadUrl(),
});

export const register = memberMutation({
  args: {
    storageId: v.id("_storage"),
    filename: v.string(),
    parentDocumentId: v.optional(v.id("jobs")),
  },
  handler: async (ctx, { storageId, filename, parentDocumentId }) => {
    const meta = await ctx.db.system.get("_storage", storageId);
    if (!meta || (await ctx.storageClaimed(storageId))) throw new Error("File not found.");
    if (parentDocumentId && !(await ctx.db.get(parentDocumentId))) throw new Error("Job not found.");
    const reject = async (message: string) => {
      await ctx.storage.delete(storageId);
      throw new Error(message);
    };
    if (meta.size > CONFIG.limits.maxFileBytes) return reject("File is too large.");
    if (meta.contentType !== "application/pdf") return reject("Only PDF files are allowed.");

    const existing = await ctx.db
      .query("jobs")
      .withIndex("by_tenant_sha256", (q) => q.eq("tenantId", ctx.tenantId).eq("sha256", meta.sha256))
      .first();
    if (existing) {
      await ctx.storage.delete(storageId);
      await ctx.db.patch(existing._id, { dedupeHits: (existing.dedupeHits ?? 0) + 1 });
      return { jobId: existing._id, deduped: true, rescannable: canRescan(existing.status) };
    }
    const jobId = await ctx.db.insert("jobs", {
      tenantId: ctx.tenantId,
      storageId,
      filename: filename.slice(0, 200),
      sha256: meta.sha256,
      status: "uploaded",
      ...(parentDocumentId ? { parentDocumentId } : {}),
    });
    await startProcessing(ctx, jobId);
    return { jobId, deduped: false, rescannable: false };
  },
});

export const get = memberQuery({
  args: { jobId: v.id("jobs") },
  handler: async (ctx, { jobId }) => ctx.db.get(jobId),
});

export const list = memberQuery({
  args: {},
  handler: async (ctx) =>
    ctx.db
      .query("jobs")
      .withIndex("by_tenant", (q) => q.eq("tenantId", ctx.tenantId))
      .order("desc")
      .take(CONFIG.limits.listJobs),
});

export const reprocess = memberMutation({
  args: { jobId: v.id("jobs") },
  handler: async (ctx, { jobId }) => {
    const job = await ctx.db.get(jobId);
    if (!job) throw new Error("Job not found.");
    return reprocessJob(ctx, job, job.status === "failed" ? "RETRY" : "RERUN");
  },
});
