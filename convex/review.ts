import { v } from "convex/values";
import { CONFIG } from "../src/config";
import { getByPath, setByPath } from "../src/lib/paths";
import { isRecord } from "../src/lib/isRecord";
import { parseIssues } from "../src/lib/types";
import { memberMutation } from "./lib/guard";
import { sendDocEvent } from "./docStatus";

export const correct = memberMutation({
  args: { jobId: v.id("jobs"), path: v.string(), value: v.any() },
  handler: async (ctx, { jobId, path, value }) => {
    const job = await ctx.db.get(jobId);
    if (!job || !job.fields || !job.docType) throw new Error("Job has no extracted fields.");
    const field = getByPath(job.fields, `${path}`);
    if (!isRecord(field) || !("value" in field)) throw new Error(`Unknown field: ${path}`);
    const original = field["value"];
    const fields = structuredClone(job.fields);
    if (!setByPath(fields, `${path}.value`, value)) throw new Error(`Cannot set field: ${path}`);
    const issues = parseIssues(job.issues).filter((i) => i.path !== path);
    const open = await ctx.db
      .query("evalCases")
      .withIndex("by_tenant_sha256", (q) => q.eq("tenantId", ctx.tenantId).eq("sha256", job.sha256))
      .take(CONFIG.limits.maxEvalCasesPerDoc);
    const known = open.find((c) => c.path === path);
    if (known) {
      await ctx.db.patch(known._id, { expected: value });
    } else {
      if (open.length >= CONFIG.limits.maxEvalCasesPerDoc) throw new Error("Eval case limit reached.");
      await ctx.db.insert("evalCases", {
        tenantId: ctx.tenantId,
        sha256: job.sha256,
        jobId,
        docType: job.docType,
        path: `${path}`,
        expected: value,
        original,
      });
    }
    await sendDocEvent(ctx, jobId, { type: "CORRECTED", issueCount: issues.length });
    await ctx.db.patch(jobId, { fields, issues });
  },
});

export const approve = memberMutation({
  args: { jobId: v.id("jobs") },
  handler: async (ctx, { jobId }) => {
    await sendDocEvent(ctx, jobId, { type: "APPROVE" });
  },
});

export const reject = memberMutation({
  args: { jobId: v.id("jobs") },
  handler: async (ctx, { jobId }) => {
    await sendDocEvent(ctx, jobId, { type: "REJECT" });
  },
});
