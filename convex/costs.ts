import { v } from "convex/values";
import { CONFIG } from "../src/config";
import { rollupCosts } from "../src/lib/costRollup";
import { memberQuery } from "./lib/guard";

export const rollup = memberQuery({
  args: { days: v.optional(v.number()) },
  handler: async (ctx, { days }) => {
    const window = days ?? CONFIG.limits.costRollupDays;
    const rows = await ctx.db.query("extractionRuns").order("desc").take(CONFIG.limits.costRollupRuns);
    return rollupCosts(rows, { nowMs: Date.now(), days: window });
  },
});
