import { v } from "convex/values";
import { CONFIG } from "../src/config";
import { adminQuery } from "./lib/guard";

export const forJob = adminQuery({
  args: { jobId: v.id("jobs") },
  handler: async (ctx, { jobId }) => {
    const job = await ctx.db.get(jobId);
    if (!job) return null;
    const rows = await ctx.db
      .query("stepRuns")
      .withIndex("by_tenant_job_step", (q) => q.eq("tenantId", ctx.tenantId).eq("jobId", jobId))
      .take(CONFIG.limits.maxStepRows);
    const steps = rows
      .map((r) => ({
        step: r.step,
        state: r.state,
        attempts: r.attempts,
        startedAt: r.startedAt,
        finishedAt: r.finishedAt ?? null,
        durationMs: r.durationMs ?? null,
        model: r.model ?? null,
        promptVersion: r.promptVersion ?? null,
        errorCode: r.errorCode ?? null,
        error: r.error ?? null,
        resumed: r.resumed ?? false,
        idempotentHits: r.idempotentHits,
        guards: r.guards,
        costUsd: r.usage?.costUsd ?? null,
        tokens: r.usage ? r.usage.promptTokens + r.usage.completionTokens : null,
      }))
      .sort((a, b) => a.startedAt - b.startedAt);
    return { jobId, filename: job.filename, steps, limitReached: rows.length >= CONFIG.limits.maxStepRows };
  },
});
