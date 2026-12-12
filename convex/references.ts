import { v } from "convex/values";
import { CONFIG } from "../src/config";
import { tenantInternalMutation, tenantInternalQuery } from "./lib/guard";
import { vRefEdge, vRefNode } from "./schema";

export const replaceGraph = tenantInternalMutation({
  args: {
    jobId: v.id("jobs"),
    nodes: v.array(vRefNode),
    edges: v.array(vRefEdge),
  },
  handler: async (ctx, { jobId, nodes, edges }) => {
    const keep = { nodes: nodes.slice(0, CONFIG.limits.maxRefNodes), edges: edges.slice(0, CONFIG.limits.maxRefEdges) };
    const oldNodes = await ctx.db
      .query("referenceNodes")
      .withIndex("by_tenant_job", (q) => q.eq("tenantId", ctx.tenantId).eq("jobId", jobId))
      .take(CONFIG.limits.maxRefNodes);
    const oldEdges = await ctx.db
      .query("referenceEdges")
      .withIndex("by_tenant_job", (q) => q.eq("tenantId", ctx.tenantId).eq("jobId", jobId))
      .take(CONFIG.limits.maxRefEdges);
    for (const r of [...oldNodes, ...oldEdges]) await ctx.db.delete(r._id);
    for (const n of keep.nodes) await ctx.db.insert("referenceNodes", { tenantId: ctx.tenantId, jobId, ...n });
    for (const e of keep.edges) await ctx.db.insert("referenceEdges", { tenantId: ctx.tenantId, jobId, ...e });
    return { nodes: keep.nodes.length, edges: keep.edges.length };
  },
});

export const forJob = tenantInternalQuery({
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
      edges: edges.map(({ type, from, to, scope, precedence }) => ({ type, from, to, scope, precedence })),
    };
  },
});
