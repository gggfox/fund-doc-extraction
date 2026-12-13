import { CONFIG } from "../src/config";
import type { DocStatus } from "../src/lib/docStatus";
import { ACTIVE_GROUPS, QUEUE_GROUP_ORDER, statusesOf, summarizeQueue, type QueueGroup, type QueueSummary } from "../src/lib/queue";
import { memberQuery, type TenantQueryCtx } from "./lib/guard";

async function takeStatus(ctx: TenantQueryCtx, status: DocStatus, limit: number) {
  const rows = await ctx.db
    .query("jobs")
    .withIndex("by_tenant_status", (q) => q.eq("tenantId", ctx.tenantId).eq("status", status))
    .order("desc")
    .take(limit + 1);
  return {
    status,
    rows: rows.map((j) => ({ _id: j._id, _creationTime: j._creationTime, filename: j.filename, status: j.status, stage: j.stage, error: j.error, errorCode: j.errorCode })),
  };
}

export async function queueSummary(ctx: TenantQueryCtx, groups: readonly QueueGroup[]): Promise<QueueSummary> {
  const limit = CONFIG.limits.queueCountPerStatus;
  const taken = await Promise.all(statusesOf(groups).map((s) => takeStatus(ctx, s, limit)));
  const oldest = groups.includes("waiting")
    ? await ctx.db
        .query("jobs")
        .withIndex("by_tenant_status", (q) => q.eq("tenantId", ctx.tenantId).eq("status", "uploaded"))
        .order("asc")
        .first()
    : null;
  return summarizeQueue({ taken, oldestWaitingAt: oldest?._creationTime ?? null, limit, listed: CONFIG.limits.queueListed });
}

export const summary = memberQuery({
  args: {},
  handler: (ctx) => queueSummary(ctx, QUEUE_GROUP_ORDER),
});

export const activeSummary = (ctx: TenantQueryCtx) => queueSummary(ctx, ACTIVE_GROUPS);
