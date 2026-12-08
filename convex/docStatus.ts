import { nextDocStatus, type DocEvent } from "../src/lib/docStatus";
import type { Id } from "./_generated/dataModel";
import type { MutationCtx } from "./_generated/server";

export async function sendDocEvent(ctx: MutationCtx, jobId: Id<"jobs">, event: DocEvent) {
  const job = await ctx.db.get(jobId);
  if (!job) throw new Error("Job not found.");
  const status = nextDocStatus(job.status, event);
  await ctx.db.patch(jobId, { status });
  return { job, status };
}
