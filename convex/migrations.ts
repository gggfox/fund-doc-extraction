import { v } from "convex/values";
import { CONFIG } from "../src/config";
import { internal } from "./_generated/api";
import { internalMutation, internalQuery, type QueryCtx } from "./_generated/server";
import { ensureDefaultTenant } from "./lib/guard";

const untagged = (ctx: QueryCtx, limit: number) =>
  ctx.db.query("users").withIndex("by_tenant", (q) => q.eq("tenantId", undefined)).take(limit);

export const backfillTenants = internalMutation({
  args: { round: v.optional(v.number()) },
  handler: async (ctx, { round = 0 }) => {
    const tenantId = await ensureDefaultTenant(ctx);
    const rows = await untagged(ctx, CONFIG.limits.tenantBackfillBatch);
    for (const row of rows) await ctx.db.patch(row._id, { tenantId });
    const more = rows.length === CONFIG.limits.tenantBackfillBatch;
    const patched = rows.length;
    if (more && round + 1 < CONFIG.limits.tenantBackfillRounds) {
      await ctx.scheduler.runAfter(0, internal.migrations.backfillTenants, { round: round + 1 });
    }
    return { tenantId, round, patched, more };
  },
});

export const backfillStatus = internalQuery({
  args: {},
  handler: async (ctx) => {
    const limit = CONFIG.limits.tenantBackfillBatch;
    const count = (await untagged(ctx, limit)).length;
    return { untagged: { users: count }, done: count === 0, countLimit: limit };
  },
});
