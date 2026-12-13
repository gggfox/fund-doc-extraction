import { vWorkflowId, WorkflowManager, type WorkflowCtx } from "@convex-dev/workflow";
import { vResultValidator } from "@convex-dev/workpool";
import { v } from "convex/values";
import { CONFIG } from "../src/config";
import { runStages } from "../src/lib/stages/run";
import { resumeClassify, resumeExtract, resumeParse, type ResumableStage } from "../src/lib/stages/resume";
import { QuarantineError, type StageOps } from "../src/lib/stages/types";
import { components, internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { internalMutation } from "./_generated/server";
import type { TenantMutationCtx } from "./lib/guard";

export const workflow = new WorkflowManager(components.workflow, {
  workpoolOptions: { maxParallelism: CONFIG.limits.workflowParallelism },
});

const R = CONFIG.retries;

function convexOps(step: WorkflowCtx, tenantId: Id<"tenants">): StageOps<Id<"jobs">, Id<"extractionRuns">> {
  const at = (jobId: Id<"jobs">) => ({ tenantId, jobId });
  const resumed = async <T>(jobId: Id<"jobs">, stage: ResumableStage, parse: (raw: unknown) => T | null, docType?: string): Promise<T | null> =>
    parse(await step.runMutation(internal.progress.resumeStep, { ...at(jobId), step: stage, ...(docType ? { docType } : {}) }));
  return {
    ingest: (jobId) => step.runMutation(internal.stages.ingest, at(jobId)),
    scan: (jobId) => step.runAction(internal.stageActions.scan, at(jobId), { retry: R.scan }),
    parse: async (jobId) => {
      const out = (await resumed(jobId, "parse", resumeParse)) ?? (await step.runAction(internal.stageActions.parse, at(jobId), { retry: R.parse }));
      await step.runMutation(internal.stages.advance, { ...at(jobId), event: "PARSED" });
      return out;
    },
    split: (jobId, ranges) => step.runMutation(internal.stages.splitPacket, { ...at(jobId), ranges }),
    classify: async (jobId) =>
      (await resumed(jobId, "classify", resumeClassify)) ?? (await step.runAction(internal.stageActions.classify, at(jobId), { retry: R.classify })),
    evidence: async (jobId, docType) => {
      await step.runMutation(internal.stages.advance, { ...at(jobId), event: "CLASSIFIED" });
      return step.runAction(internal.stageActions.evidence, { ...at(jobId), docType }, { retry: R.evidence });
    },
    extract: async (jobId, docType, context, variant) => {
      const out =
        (await resumed(jobId, "extract", resumeExtract, docType)) ??
        (await step.runAction(
          internal.stageActions.extract,
          { ...at(jobId), docType, context, ...(variant ? { formVariant: variant } : {}) },
          { retry: R.extract },
        ));
      if (out.ok) await step.runMutation(internal.stages.advance, { ...at(jobId), event: "EXTRACTED" });
      return out;
    },
    verify: (jobId, { docType, doc, context, variant }) =>
      step.runAction(
        internal.stageActions.verify,
        { ...at(jobId), docType, doc, context, ...(variant ? { formVariant: variant } : {}) },
        { retry: R.verify },
      ),
    review: (jobId, issues) => step.runMutation(internal.stages.review, { ...at(jobId), issues }),
    store: async (jobId, input) => {
      const { runId } = await step.runMutation(internal.stages.store, { ...at(jobId), ...input });
      return { runId };
    },
    evaluate: (jobId, runId) => step.runMutation(internal.stages.evaluate, { ...at(jobId), runId }),
  };
}

export const processDocument = workflow.define({
  args: { jobId: v.id("jobs"), tenantId: v.id("tenants") },
  handler: async (step, { jobId, tenantId }): Promise<void> => {
    try {
      await runStages(convexOps(step, tenantId), jobId);
    } catch (e) {
      if (!(e instanceof QuarantineError)) throw e;
    }
  },
});

export const onDone = internalMutation({
  args: { workflowId: vWorkflowId, result: vResultValidator, context: v.object({ jobId: v.id("jobs") }) },
  handler: async (ctx, { result, context }): Promise<void> => {
    if (result.kind === "success") return;
    const error = result.kind === "failed" ? result.error : "Workflow was canceled.";
    const job = await ctx.db.get(context.jobId);
    if (!job) return;
    const { tenantId } = job;
    await ctx.runMutation(internal.stages.markFailed, { jobId: context.jobId, tenantId, error });
  },
});

export async function startProcessing(ctx: TenantMutationCtx, jobId: Id<"jobs">): Promise<void> {
  const workflowId = await workflow.start(
    ctx,
    internal.workflow.processDocument,
    { jobId, tenantId: ctx.tenantId },
    { onComplete: internal.workflow.onDone, context: { jobId } },
  );
  await ctx.db.patch(jobId, { workflowId });
}
