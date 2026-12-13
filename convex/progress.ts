import { v } from "convex/values";
import { CONFIG } from "../src/config";
import { addCost, ZERO_USAGE } from "../src/lib/llm";
import { findResumable, type ResumeExpect } from "../src/lib/stages/resume";
import { promptVersionOf } from "../src/lib/versions";
import type { Stage } from "../src/lib/stages/types";
import { finishRow, pipelineView, startRow, type FinishPatch, type StepRow } from "../src/lib/stepProgress";
import type { Doc, Id } from "./_generated/dataModel";
import { memberQuery, tenantInternalMutation, type TenantMutationCtx, type TenantQueryCtx } from "./lib/guard";
import { readModelSettings } from "./modelConfig";
import { vGuard, vStage, vUsage } from "./schema";

const RUNNING_STATUSES = ["uploaded", "parsing", "classifying", "extracting", "verifying"] as const;

const toRow = (d: Doc<"stepRuns">): StepRow => ({
  step: d.step,
  state: d.state,
  attempts: d.attempts,
  startedAt: d.startedAt,
  guards: d.guards,
  idempotentHits: d.idempotentHits,
  ...(d.finishedAt === undefined ? {} : { finishedAt: d.finishedAt }),
  ...(d.durationMs === undefined ? {} : { durationMs: d.durationMs }),
  ...(d.model === undefined ? {} : { model: d.model }),
  ...(d.promptVersion === undefined ? {} : { promptVersion: d.promptVersion }),
  ...(d.contextPath === undefined ? {} : { contextPath: d.contextPath }),
  ...(d.usage === undefined ? {} : { usage: d.usage }),
  ...(d.error === undefined ? {} : { error: d.error }),
  ...(d.errorCode === undefined ? {} : { errorCode: d.errorCode }),
  ...(d.resumed === undefined ? {} : { resumed: d.resumed }),
});

export const NO_WORKFLOW = "none";

async function findRow(ctx: TenantQueryCtx, jobId: Id<"jobs">, workflowId: string, step: Stage) {
  return ctx.db
    .query("stepRuns")
    .withIndex("by_tenant_job_step", (q) => q.eq("tenantId", ctx.tenantId).eq("jobId", jobId).eq("workflowId", workflowId).eq("step", step))
    .first();
}

export async function beginStep(ctx: TenantMutationCtx, jobId: Id<"jobs">, step: Stage): Promise<Id<"stepRuns">> {
  const job = await ctx.db.get(jobId);
  if (!job) throw new Error("Job not found.");
  const workflowId = job.workflowId ?? NO_WORKFLOW;
  const prev = await findRow(ctx, jobId, workflowId, step);
  const next = startRow(prev ? toRow(prev) : undefined, step, Date.now());
  if (prev) {
    await ctx.db.patch(prev._id, { ...next, finishedAt: undefined, durationMs: undefined, error: undefined, errorCode: undefined, checkpoint: undefined, resumed: undefined });
    return prev._id;
  }
  return ctx.db.insert("stepRuns", { tenantId: ctx.tenantId, jobId, workflowId, ...next });
}

export async function endStep(
  ctx: TenantMutationCtx,
  stepRunId: Id<"stepRuns">,
  outcome: "succeeded" | "failed",
  patch: FinishPatch,
): Promise<{ idempotentHit: boolean }> {
  const doc = await ctx.db.get(stepRunId);
  if (!doc) throw new Error("Step row not found.");
  const { row, idempotentHit } = finishRow(toRow(doc), outcome, Date.now(), patch);
  if (idempotentHit) {
    await ctx.db.patch(stepRunId, { idempotentHits: row.idempotentHits });
    return { idempotentHit };
  }
  await ctx.db.patch(stepRunId, { ...row, step: doc.step });
  if (outcome === "succeeded" && patch.usage) await addJobUsage(ctx, doc.jobId, row.step, patch.usage);
  return { idempotentHit };
}

async function addJobUsage(ctx: TenantMutationCtx, jobId: Id<"jobs">, stage: string, usage: typeof ZERO_USAGE) {
  const job = await ctx.db.get(jobId);
  if (!job) return;
  const prev = job.usage ?? ZERO_USAGE;
  await ctx.db.patch(jobId, {
    stage,
    usage: {
      promptTokens: prev.promptTokens + usage.promptTokens,
      completionTokens: prev.completionTokens + usage.completionTokens,
      cachedTokens: prev.cachedTokens + usage.cachedTokens,
      ...addCost(prev, usage),
    },
  });
}

export const startStep = tenantInternalMutation({
  args: { jobId: v.id("jobs"), step: vStage },
  handler: (ctx, { jobId, step }) => beginStep(ctx, jobId, step),
});

export const finishStep = tenantInternalMutation({
  args: {
    stepRunId: v.id("stepRuns"),
    outcome: v.union(v.literal("succeeded"), v.literal("failed")),
    guards: v.optional(v.array(vGuard)),
    model: v.optional(v.string()),
    promptVersion: v.optional(v.string()),
    contextPath: v.optional(v.string()),
    usage: v.optional(vUsage),
    error: v.optional(v.string()),
    errorCode: v.optional(v.string()),
    checkpoint: v.optional(v.any()),
  },
  handler: async (ctx, { stepRunId, outcome, checkpoint, ...patch }) => {
    const res = await endStep(ctx, stepRunId, outcome, {
      ...patch,
      ...(patch.error === undefined ? {} : { error: patch.error.slice(0, CONFIG.limits.eventErrorChars) }),
    });
    if (outcome === "succeeded" && checkpoint !== undefined && !res.idempotentHit) await ctx.db.patch(stepRunId, { checkpoint });
    return res;
  },
});

const vResumable = v.union(v.literal("parse"), v.literal("classify"), v.literal("extract"));

export const resumeStep = tenantInternalMutation({
  args: { jobId: v.id("jobs"), step: vResumable, docType: v.optional(v.string()) },
  handler: async (ctx, { jobId, step, docType }): Promise<unknown> => {
    const job = await ctx.db.get(jobId);
    if (!job) throw new Error("Job not found.");
    const workflowId = job.workflowId ?? NO_WORKFLOW;
    const rows = await ctx.db
      .query("stepRuns")
      .withIndex("by_tenant_job_step", (q) => q.eq("tenantId", ctx.tenantId).eq("jobId", jobId))
      .take(CONFIG.limits.maxStepRows);
    const models = (await readModelSettings(ctx)).models;
    const want: ResumeExpect = {
      step,
      model: step === "parse" ? undefined : models[step],
      promptVersion: step === "parse" ? undefined : promptVersionOf(docType ?? ""),
    };
    const prior = findResumable(rows, want);
    if (!prior) return null;
    if (prior.workflowId !== workflowId) {
      await ctx.db.insert("stepRuns", {
        tenantId: ctx.tenantId,
        jobId,
        workflowId,
        step,
        state: "succeeded",
        attempts: 0,
        startedAt: Date.now(),
        finishedAt: Date.now(),
        durationMs: 0,
        guards: prior.guards,
        idempotentHits: 0,
        resumed: true,
        checkpoint: prior.checkpoint,
        ...(prior.model === undefined ? {} : { model: prior.model }),
        ...(prior.promptVersion === undefined ? {} : { promptVersion: prior.promptVersion }),
      });
    }
    return prior.checkpoint;
  },
});

export async function failRunningSteps(ctx: TenantMutationCtx, jobId: Id<"jobs">, error: string): Promise<void> {
  const job = await ctx.db.get(jobId);
  const rows = await ctx.db
    .query("stepRuns")
    .withIndex("by_tenant_job_step", (q) => q.eq("tenantId", ctx.tenantId).eq("jobId", jobId).eq("workflowId", job?.workflowId ?? NO_WORKFLOW))
    .take(CONFIG.limits.maxStepRows);
  for (const r of rows.filter((x) => x.state === "running")) await endStep(ctx, r._id, "failed", { error });
}

async function viewFor(ctx: TenantQueryCtx, job: Doc<"jobs">) {
  const rows = await ctx.db
    .query("stepRuns")
    .withIndex("by_tenant_job_step", (q) => q.eq("tenantId", ctx.tenantId).eq("jobId", job._id).eq("workflowId", job.workflowId ?? NO_WORKFLOW))
    .take(CONFIG.limits.maxStepRows);
  const steps = pipelineView(rows.map(toRow), job.dedupeHits ?? 0);
  return {
    jobId: job._id,
    filename: job.filename,
    status: job.status,
    dedupeHits: job.dedupeHits ?? 0,
    steps,
    running: steps.find((s) => s.state === "running")?.step ?? null,
  };
}

export const forJob = memberQuery({
  args: { jobId: v.id("jobs") },
  handler: async (ctx, { jobId }) => {
    const job = await ctx.db.get(jobId);
    return job ? viewFor(ctx, job) : null;
  },
});

export const active = memberQuery({
  args: {},
  handler: async (ctx) => {
    const jobs: Doc<"jobs">[] = [];
    for (const status of RUNNING_STATUSES) {
      const rows = await ctx.db
        .query("jobs")
        .withIndex("by_tenant_status", (q) => q.eq("tenantId", ctx.tenantId).eq("status", status))
        .take(CONFIG.limits.activeJobs);
      jobs.push(...rows);
    }
    return Promise.all(jobs.slice(0, CONFIG.limits.activeJobs).map((j) => viewFor(ctx, j)));
  },
});
