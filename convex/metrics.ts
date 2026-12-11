import { CONFIG } from "../src/config";
import { approvalStats, dayOf } from "../src/lib/approvalStats";
import { parseIssues } from "../src/lib/types";
import { memberQuery } from "./lib/guard";

export const approval = memberQuery({
  args: {},
  handler: async (ctx) => {
    const rows = await ctx.db
      .query("extractionRuns")
      .withIndex("by_tenant", (q) => q.eq("tenantId", ctx.tenantId))
      .order("desc")
      .take(CONFIG.limits.maxMetricRuns);
    const lite = rows.map((r) => ({
      docType: r.docType,
      status: r.status,
      day: dayOf(r._creationTime),
      issueCodes: parseIssues(r.issues).map((i) => i.code),
    }));
    return { ...approvalStats(lite), truncated: rows.length >= CONFIG.limits.maxMetricRuns };
  },
});
