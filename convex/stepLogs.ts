import { v } from "convex/values";
import { CONFIG } from "../src/config";
import type { Stage } from "../src/lib/stages/types";
import type { Doc, Id } from "./_generated/dataModel";
import { adminQuery, type TenantQueryCtx } from "./lib/guard";
import { NO_WORKFLOW } from "./progress";
import { vStage } from "./schema";

function logRow(r: Doc<"stepRuns">) {
  return {
    id: r._id,
    jobId: r.jobId,
    step: r.step,
    state: r.state,
    attempts: r.attempts,
    startedAt: r.startedAt,
    durationMs: r.durationMs ?? null,
    model: r.model ?? null,
    errorCode: r.errorCode ?? null,
    error: r.error ?? null,
    usage: r.usage ? { costUsd: r.usage.costUsd, tokens: r.usage.promptTokens + r.usage.completionTokens } : null,
    guards: r.guards.map(({ name, passed }) => ({ name, passed })),
  };
}

type Filter = { since: number; errorsOnly: boolean; step?: Stage | undefined };

function newestFirst(ctx: TenantQueryCtx, { since, errorsOnly, step }: Filter) {
  if (step !== undefined && errorsOnly) {
    return ctx.db
      .query("stepRuns")
      .withIndex("by_tenant_step_state_started", (q) => q.eq("tenantId", ctx.tenantId).eq("step", step).eq("state", "failed").gte("startedAt", since))
      .order("desc");
  }
  if (step !== undefined) {
    return ctx.db
      .query("stepRuns")
      .withIndex("by_tenant_step_started", (q) => q.eq("tenantId", ctx.tenantId).eq("step", step).gte("startedAt", since))
      .order("desc");
  }
  if (errorsOnly) {
    return ctx.db
      .query("stepRuns")
      .withIndex("by_tenant_state_started", (q) => q.eq("tenantId", ctx.tenantId).eq("state", "failed").gte("startedAt", since))
      .order("desc");
  }
  return ctx.db
    .query("stepRuns")
    .withIndex("by_tenant_started", (q) => q.eq("tenantId", ctx.tenantId).gte("startedAt", since))
    .order("desc");
}

async function filenames(ctx: TenantQueryCtx, jobIds: Id<"jobs">[]) {
  const jobs = await Promise.all([...new Set(jobIds)].map((id) => ctx.db.get(id)));
  return new Map(jobs.flatMap((j) => (j ? [[j._id, j.filename] as const] : [])));
}

export const recent = adminQuery({
  args: { since: v.number(), errorsOnly: v.boolean(), step: v.optional(vStage) },
  handler: async (ctx, args) => {
    const limit = CONFIG.limits.maxLogRows;
    const found = await newestFirst(ctx, args).take(limit + 1);
    const shown = found.slice(0, limit);
    const names = await filenames(ctx, shown.map((r) => r.jobId));
    return {
      rows: shown.map((r) => ({ ...logRow(r), filename: names.get(r.jobId) ?? null })),
      limit,
      limitReached: found.length > limit,
    };
  },
});

export const forStep = adminQuery({
  args: { jobId: v.id("jobs"), step: vStage },
  handler: async (ctx, { jobId, step }) => {
    const job = await ctx.db.get(jobId);
    if (!job) return null;
    const row = await ctx.db
      .query("stepRuns")
      .withIndex("by_tenant_job_step", (q) => q.eq("tenantId", ctx.tenantId).eq("jobId", jobId).eq("workflowId", job.workflowId ?? NO_WORKFLOW).eq("step", step))
      .first();
    return { row: row ? logRow(row) : null };
  },
});
