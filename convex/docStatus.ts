import { CONFIG } from "../src/config";
import { nextDocStatus, type DocEvent } from "../src/lib/docStatus";
import { packetStatus } from "../src/lib/packet";
import type { Id } from "./_generated/dataModel";
import type { MutationCtx } from "./_generated/server";

export async function sendDocEvent(ctx: MutationCtx, jobId: Id<"jobs">, event: DocEvent) {
  const job = await ctx.db.get(jobId);
  if (!job) throw new Error("Job not found.");
  const status = nextDocStatus(job.status, event);
  await ctx.db.patch(jobId, { status });
  if (job.parentDocumentId) await syncPacket(ctx, job.parentDocumentId);
  return { job, status };
}

export async function packetChildren(ctx: MutationCtx, parentId: Id<"jobs">) {
  return ctx.db
    .query("jobs")
    .withIndex("by_parent", (q) => q.eq("parentDocumentId", parentId))
    .take(CONFIG.limits.maxPacketDocuments);
}

export async function syncPacket(ctx: MutationCtx, parentId: Id<"jobs">): Promise<void> {
  const children = await packetChildren(ctx, parentId);
  await ctx.db.patch(parentId, { packetStatus: packetStatus(children.map((c) => c.status)) });
}
