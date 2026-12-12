import { v } from "convex/values";
import { CONFIG } from "../src/config";
import { internal } from "./_generated/api";
import type { Id, TableNames } from "./_generated/dataModel";
import { internalMutation, internalQuery, type QueryCtx } from "./_generated/server";
import { ensureDefaultTenant } from "./lib/guard";

export const TENANT_TABLES = [
  "users",
  "jobs",
  "modelConfig",
  "modelConfigLog",
  "pages",
  "extractionRuns",
  "stepRuns",
  "referenceNodes",
  "referenceEdges",
  "fieldEvidence",
  "evalRuns",
  "evalCases",
  "goldenLabels",
] as const satisfies readonly TableNames[];

type TenantTable = (typeof TENANT_TABLES)[number];
type Untagged = { _id: Id<TenantTable> };

async function untagged(ctx: QueryCtx, table: TenantTable, limit: number): Promise<Untagged[]> {
  const none = undefined;
  switch (table) {
    case "users":
      return ctx.db.query("users").withIndex("by_tenant", (q) => q.eq("tenantId", none)).take(limit);
    case "jobs":
      return ctx.db.query("jobs").withIndex("by_tenant", (q) => q.eq("tenantId", none)).take(limit);
    case "modelConfig":
      return ctx.db.query("modelConfig").withIndex("by_tenant_step", (q) => q.eq("tenantId", none)).take(limit);
    case "modelConfigLog":
      return ctx.db.query("modelConfigLog").withIndex("by_tenant_changed_at", (q) => q.eq("tenantId", none)).take(limit);
    case "pages":
      return ctx.db.query("pages").withIndex("by_tenant_job", (q) => q.eq("tenantId", none)).take(limit);
    case "extractionRuns":
      return ctx.db.query("extractionRuns").withIndex("by_tenant", (q) => q.eq("tenantId", none)).take(limit);
    case "stepRuns":
      return ctx.db.query("stepRuns").withIndex("by_tenant_job_step", (q) => q.eq("tenantId", none)).take(limit);
    case "referenceNodes":
      return ctx.db.query("referenceNodes").withIndex("by_tenant_job", (q) => q.eq("tenantId", none)).take(limit);
    case "referenceEdges":
      return ctx.db.query("referenceEdges").withIndex("by_tenant_job", (q) => q.eq("tenantId", none)).take(limit);
    case "fieldEvidence":
      return ctx.db.query("fieldEvidence").withIndex("by_tenant_run", (q) => q.eq("tenantId", none)).take(limit);
    case "evalRuns":
      return ctx.db.query("evalRuns").withIndex("by_tenant", (q) => q.eq("tenantId", none)).take(limit);
    case "evalCases":
      return ctx.db.query("evalCases").withIndex("by_tenant_sha256", (q) => q.eq("tenantId", none)).take(limit);
    case "goldenLabels":
      return ctx.db.query("goldenLabels").withIndex("by_tenant", (q) => q.eq("tenantId", none)).take(limit);
  }
}

export const backfillTenants = internalMutation({
  args: { round: v.optional(v.number()) },
  handler: async (ctx, { round = 0 }) => {
    const tenantId = await ensureDefaultTenant(ctx);
    let budget = CONFIG.limits.tenantBackfillBatch;
    let patched = 0;
    for (const table of TENANT_TABLES) {
      const rows = await untagged(ctx, table, budget);
      for (const row of rows) await ctx.db.patch(row._id, { tenantId });
      patched += rows.length;
      budget -= rows.length;
      if (budget === 0) break;
    }
    const more = budget === 0;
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
    const counts: Record<string, number> = {};
    for (const table of TENANT_TABLES) counts[table] = (await untagged(ctx, table, limit)).length;
    return { untagged: counts, done: Object.values(counts).every((n) => n === 0), countLimit: limit };
  },
});
