import { v } from "convex/values";
import { CONFIG } from "../src/config";
import { getByPath, setByPath } from "../src/lib/paths";
import type { Issue } from "../src/lib/types";
import { mutation } from "./_generated/server";

export const correct = mutation({
  args: { jobId: v.id("jobs"), path: v.string(), value: v.any() },
  handler: async (ctx, { jobId, path, value }) => {
    const job = await ctx.db.get(jobId);
    if (!job || !job.fields || !job.docType) throw new Error("Job has no extracted fields.");
    if (job.status !== "needs_review" && job.status !== "complete") throw new Error("Job is not ready for review.");
    const field = getByPath(job.fields, `${path}`) as { value?: unknown } | undefined;
    if (!field || typeof field !== "object" || !("value" in field)) throw new Error(`Unknown field: ${path}`);
    const original = field.value;
    const fields = structuredClone(job.fields);
    if (!setByPath(fields, `${path}.value`, value)) throw new Error(`Cannot set field: ${path}`);
    const issues = ((job.issues ?? []) as Issue[]).filter((i) => i.path !== path);
    const open = await ctx.db
      .query("evalCases")
      .withIndex("by_sha256", (q) => q.eq("sha256", job.sha256))
      .take(CONFIG.limits.maxEvalCasesPerDoc);
    if (open.length >= CONFIG.limits.maxEvalCasesPerDoc) throw new Error("Eval case limit reached.");
    await ctx.db.insert("evalCases", {
      sha256: job.sha256,
      jobId,
      docType: job.docType,
      path: `${path}`,
      expected: value,
      original,
    });
    await ctx.db.patch(jobId, { fields, issues, status: issues.length > 0 ? "needs_review" : "complete" });
  },
});
