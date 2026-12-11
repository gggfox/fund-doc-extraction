import { runKey } from "../src/lib/runKey";
import type { Doc } from "./_generated/dataModel";
import type { TenantMutationCtx } from "./lib/guard";
import { sendDocEvent } from "./docStatus";
import { readModelSettings } from "./modelConfig";
import { startProcessing } from "./workflow";

export async function reprocessJob(ctx: TenantMutationCtx, job: Doc<"jobs">, event: "RERUN" | "RETRY") {
  const latest = job.latestRunId ? await ctx.db.get(job.latestRunId) : null;
  if (latest && job.status !== "failed" && latest.idempotencyKey === runKey(job.sha256, latest.docType, (await readModelSettings(ctx)).models)) {
    return { started: false, reason: "same_versions" as const };
  }
  await sendDocEvent(ctx, job._id, { type: event });
  await startProcessing(ctx, job._id);
  return { started: true, reason: null };
}
