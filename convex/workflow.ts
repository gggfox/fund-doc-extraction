import { vWorkflowId, WorkflowManager, type WorkflowCtx } from "@convex-dev/workflow";
import { vResultValidator } from "@convex-dev/workpool";
import { v } from "convex/values";
import { CONFIG } from "../src/config";
import { runStages } from "../src/lib/stages/run";
import { QuarantineError, type StageOps } from "../src/lib/stages/types";
import { components, internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { internalMutation, type MutationCtx } from "./_generated/server";

export const workflow = new WorkflowManager(components.workflow, {
  workpoolOptions: { maxParallelism: CONFIG.limits.workflowParallelism },
});

const R = CONFIG.retries;

function convexOps(step: WorkflowCtx): StageOps<Id<"jobs">, Id<"extractionRuns">> {
  const id = (jobId: Id<"jobs">) => jobId;
  return {
    ingest: (jobId) => step.runMutation(internal.stages.ingest, { jobId: id(jobId) }),
    scan: (jobId) => step.runAction(internal.stageActions.scan, { jobId: id(jobId) }, { retry: R.scan }),
    parse: async (jobId) => {
      const out = await step.runAction(internal.stageActions.parse, { jobId: id(jobId) }, { retry: R.parse });
      await step.runMutation(internal.stages.advance, { jobId: id(jobId), event: "PARSED" });
      return out;
    },
    split: (jobId, ranges) => step.runMutation(internal.stages.splitPacket, { jobId: id(jobId), ranges }),
    classify: (jobId) => step.runAction(internal.stageActions.classify, { jobId: id(jobId) }, { retry: R.classify }),
    evidence: async (jobId, docType) => {
      await step.runMutation(internal.stages.advance, { jobId: id(jobId), event: "CLASSIFIED" });
      return step.runAction(internal.stageActions.evidence, { jobId: id(jobId), docType }, { retry: R.evidence });
    },
    extract: async (jobId, docType, context, variant) => {
      const out = await step.runAction(
        internal.stageActions.extract,
        { jobId: id(jobId), docType, context, ...(variant ? { formVariant: variant } : {}) },
        { retry: R.extract },
      );
      if (out.ok) await step.runMutation(internal.stages.advance, { jobId: id(jobId), event: "EXTRACTED" });
      return out;
    },
    verify: (jobId, { docType, doc, context, variant }) =>
      step.runAction(
        internal.stageActions.verify,
        { jobId: id(jobId), docType, doc, context, ...(variant ? { formVariant: variant } : {}) },
        { retry: R.verify },
      ),
    review: (jobId, issues) => step.runMutation(internal.stages.review, { jobId: id(jobId), issues }),
    store: async (jobId, input) => {
      const { runId } = await step.runMutation(internal.stages.store, { jobId: id(jobId), ...input });
      return { runId };
    },
    evaluate: (jobId, runId) =>
      step.runMutation(internal.stages.evaluate, { jobId: id(jobId), runId }),
  };
}

export const processDocument = workflow.define({
  args: { jobId: v.id("jobs") },
  handler: async (step, { jobId }): Promise<void> => {
    try {
      await runStages(convexOps(step), jobId);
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
    await ctx.runMutation(internal.stages.markFailed, { jobId: context.jobId, error });
  },
});

export async function startProcessing(ctx: MutationCtx, jobId: Id<"jobs">): Promise<void> {
  const workflowId = await workflow.start(
    ctx,
    internal.workflow.processDocument,
    { jobId },
    { onComplete: internal.workflow.onDone, context: { jobId } },
  );
  await ctx.db.patch(jobId, { workflowId });
}
