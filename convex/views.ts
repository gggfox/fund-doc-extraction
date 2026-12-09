import { v } from "convex/values";
import { CONFIG } from "../src/config";
import { parseIssues } from "../src/lib/types";
import { query } from "./_generated/server";

export const pages = query({
  args: { jobId: v.id("jobs") },
  handler: async (ctx, { jobId }) =>
    ctx.db
      .query("pages")
      .withIndex("by_job", (q) => q.eq("jobId", jobId))
      .take(CONFIG.limits.maxPages),
});

export const runs = query({
  args: {},
  handler: async (ctx) => {
    const rows = await ctx.db.query("extractionRuns").order("desc").take(CONFIG.limits.listJobs);
    return Promise.all(
      rows.map(async (run) => {
        const job = await ctx.db.get(run.jobId);
        return {
          _id: run._id,
          _creationTime: run._creationTime,
          jobId: run.jobId,
          docType: run.docType,
          status: run.status,
          promptVersion: run.promptVersion,
          schemaVersion: run.schemaVersion,
          usage: run.usage,
          issueCount: parseIssues(run.issues).length,
          filename: job?.filename ?? "(deleted)",
        };
      }),
    );
  },
});
