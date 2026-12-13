import { v } from "convex/values";
import { CONFIG } from "../src/config";
import { checkPair, compareRuns } from "../src/lib/compareRuns";
import { packetRows } from "../src/lib/packet";
import { parseIssues } from "../src/lib/types";
import type { Doc } from "./_generated/dataModel";
import { memberQuery } from "./lib/guard";

export const pages = memberQuery({
  args: { jobId: v.id("jobs") },
  handler: async (ctx, { jobId }) =>
    ctx.db
      .query("pages")
      .withIndex("by_tenant_job", (q) => q.eq("tenantId", ctx.tenantId).eq("jobId", jobId))
      .take(CONFIG.limits.maxPages),
});

function runRow(run: Doc<"extractionRuns">, filename: string) {
  return {
    _id: run._id,
    _creationTime: run._creationTime,
    jobId: run.jobId,
    docType: run.docType,
    status: run.status,
    promptVersion: run.promptVersion,
    schemaVersion: run.schemaVersion,
    models: run.models,
    usage: run.usage,
    issueCount: parseIssues(run.issues).length,
    filename,
  };
}

export const runs = memberQuery({
  args: {},
  handler: async (ctx) => {
    const rows = await ctx.db
      .query("extractionRuns")
      .withIndex("by_tenant", (q) => q.eq("tenantId", ctx.tenantId))
      .order("desc")
      .take(CONFIG.limits.listRuns);
    return Promise.all(rows.map(async (run) => runRow(run, (await ctx.db.get(run.jobId))?.filename ?? "(deleted)")));
  },
});

export const runsForJob = memberQuery({
  args: { jobId: v.id("jobs") },
  handler: async (ctx, { jobId }) => {
    const job = await ctx.db.get(jobId);
    const rows = await ctx.db
      .query("extractionRuns")
      .withIndex("by_tenant_job", (q) => q.eq("tenantId", ctx.tenantId).eq("jobId", jobId))
      .order("desc")
      .take(CONFIG.limits.listRuns);
    return rows.map((run) => runRow(run, job?.filename ?? "(deleted)"));
  },
});

export const packetChildren = memberQuery({
  args: { jobId: v.id("jobs") },
  handler: async (ctx, { jobId }) => {
    const rows = await ctx.db
      .query("jobs")
      .withIndex("by_tenant_parent", (q) => q.eq("tenantId", ctx.tenantId).eq("parentDocumentId", jobId))
      .take(CONFIG.limits.maxPacketDocuments + 1);
    const children = rows.map((c) => ({ id: c._id, filename: c.filename, status: c.status, ...(c.pageRange ? { pageRange: c.pageRange } : {}) }));
    return packetRows(children, CONFIG.limits.maxPacketDocuments);
  },
});

export const compare = memberQuery({
  args: { a: v.string(), b: v.string() },
  handler: async (ctx, args) => {
    const load = async (raw: string) => {
      const id = ctx.db.normalizeId("extractionRuns", raw);
      return id ? ctx.db.get(id) : null;
    };
    const [a, b] = await Promise.all([load(args.a), load(args.b)]);
    const error = checkPair(a, b);
    if (error || !a || !b) return { ok: false as const, error: error ?? "not_found" };
    const job = await ctx.db.get(a.jobId);
    const input = (r: Doc<"extractionRuns">) => ({ ...r, costUsd: r.usage.costUsd });
    return {
      ok: true as const,
      jobId: a.jobId,
      filename: job?.filename ?? "(deleted)",
      comparison: compareRuns(input(a), input(b)),
    };
  },
});

export const evidenceBoxes = memberQuery({
  args: { jobId: v.id("jobs") },
  handler: async (ctx, { jobId }) => {
    const job = await ctx.db.get(jobId);
    const runId = job?.latestRunId;
    if (!runId) return [];
    const rows = await ctx.db
      .query("fieldEvidence")
      .withIndex("by_tenant_run", (q) => q.eq("tenantId", ctx.tenantId).eq("runId", runId))
      .take(CONFIG.limits.maxEvidenceRows);
    return rows.flatMap((r) => (r.bbox ? [{ path: r.path, bbox: r.bbox }] : []));
  },
});

export const pdfUrl = memberQuery({
  args: { jobId: v.id("jobs") },
  handler: async (ctx, { jobId }) => {
    const job = await ctx.db.get(jobId);
    return job ? ctx.storage.getUrl(job.storageId) : null;
  },
});

export const referenceGraph = memberQuery({
  args: { jobId: v.id("jobs") },
  handler: async (ctx, { jobId }) => {
    const nodes = await ctx.db
      .query("referenceNodes")
      .withIndex("by_tenant_job", (q) => q.eq("tenantId", ctx.tenantId).eq("jobId", jobId))
      .take(CONFIG.limits.maxRefNodes);
    const edges = await ctx.db
      .query("referenceEdges")
      .withIndex("by_tenant_job", (q) => q.eq("tenantId", ctx.tenantId).eq("jobId", jobId))
      .take(CONFIG.limits.maxRefEdges);
    return {
      nodes: nodes.map(({ sectionId, title, start, end }) => ({ sectionId, title, start, end })),
      edges: edges.map(({ type, from, to, scope, precedence }) => ({
        type,
        from,
        to,
        ...(scope ? { scope } : {}),
        ...(precedence === undefined ? {} : { precedence }),
      })),
    };
  },
});
