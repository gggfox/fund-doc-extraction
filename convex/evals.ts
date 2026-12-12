import { v } from "convex/values";
import { CONFIG } from "../src/config";
import { CONFUSION_CELLS } from "../src/lib/evalConfusion";
import { VARIANT_CELLS } from "../src/lib/evalVariant";
import { compareModels } from "../src/lib/evalModels";
import { buildOverview } from "../src/lib/evalOverview";
import { diffReports } from "../src/lib/evalReport";
import { StoredModelSetSchema } from "../src/lib/modelConfig";
import { memberQuery, serviceMutation } from "./lib/guard";
import { vEvalCase, vEvalConfusion, vEvalField, vEvalLayer, vEvalMode, vEvalTotal, vModelSet, vVariantCell } from "./schema";

export const record = serviceMutation({
  args: {
    startedAt: v.number(),
    gitSha: v.string(),
    layer: vEvalLayer,
    mode: vEvalMode,
    promptVersion: v.string(),
    schemaVersions: v.record(v.string(), v.number()),
    models: v.optional(vModelSet),
    perField: v.array(vEvalField),
    total: vEvalTotal,
    cases: v.array(vEvalCase),
    costUsd: v.union(v.number(), v.null()),
    costUnknownCases: v.optional(v.number()),
    avgLatencyMs: v.number(),
    maxLatencyMs: v.number(),
    confusion: v.optional(v.array(vEvalConfusion)),
    variantConfusion: v.optional(v.array(vVariantCell)),
    gate: v.object({ passed: v.boolean(), problems: v.array(v.string()) }),
  },
  handler: async (ctx, run) => {
    if (run.models) StoredModelSetSchema.parse(run.models);
    if (run.perField.length > CONFIG.limits.maxEvalFields) throw new Error("Too many fields in the eval run.");
    if (run.cases.length > CONFIG.limits.maxEvalCases) throw new Error("Too many cases in the eval run.");
    if ((run.confusion?.length ?? 0) > CONFUSION_CELLS) throw new Error("Too many confusion cells in the eval run.");
    if ((run.variantConfusion?.length ?? 0) > VARIANT_CELLS) throw new Error("Too many variant cells in the eval run.");
    const previous = await ctx.db
      .query("evalRuns")
      .withIndex("by_tenant_layer_mode", (q) => q.eq("tenantId", ctx.tenantId).eq("layer", run.layer).eq("mode", run.mode))
      .order("desc")
      .first();
    const diffs = diffReports(previous, run);
    const gate = { passed: run.gate.passed, problems: run.gate.problems.slice(0, CONFIG.limits.maxEvalProblems) };
    const runId = await ctx.db.insert("evalRuns", {
      ...run,
      tenantId: ctx.tenantId,
      gate,
      diffs,
      ...(previous ? { previousRunId: previous._id } : {}),
    });
    return { runId, diffCount: diffs.length };
  },
});

export const list = memberQuery({
  args: {},
  handler: async (ctx) => {
    const rows = await ctx.db
      .query("evalRuns")
      .withIndex("by_tenant", (q) => q.eq("tenantId", ctx.tenantId))
      .order("desc")
      .take(CONFIG.limits.listEvalRuns);
    return rows.map((r) => ({
      _id: r._id,
      startedAt: r.startedAt,
      gitSha: r.gitSha,
      layer: r.layer,
      mode: r.mode,
      promptVersion: r.promptVersion,
      schemaVersions: r.schemaVersions,
      models: r.models ?? null,
      precision: r.total.precision,
      recall: r.total.recall,
      accuracy: r.total.accuracy,
      costUsd: r.costUsd,
      costUnknownCases: r.costUnknownCases ?? 0,
      avgLatencyMs: r.avgLatencyMs,
      gate: r.gate,
      diffCount: r.diffs.length,
    }));
  },
});

export const overview = memberQuery({
  args: {},
  handler: async (ctx) => {
    const latest = await ctx.db
      .query("evalRuns")
      .withIndex("by_tenant", (q) => q.eq("tenantId", ctx.tenantId))
      .order("desc")
      .first();
    if (!latest) return null;
    const sameKind = await ctx.db
      .query("evalRuns")
      .withIndex("by_tenant_layer_mode", (q) => q.eq("tenantId", ctx.tenantId).eq("layer", latest.layer).eq("mode", latest.mode))
      .order("desc")
      .take(CONFIG.limits.evalTrend + 1);
    return buildOverview(latest, sameKind, CONFIG.limits.evalTrend);
  },
});

export const byModel = memberQuery({
  args: {},
  handler: async (ctx) => {
    const rows = await ctx.db
      .query("evalRuns")
      .withIndex("by_tenant", (q) => q.eq("tenantId", ctx.tenantId))
      .order("desc")
      .take(CONFIG.limits.listEvalRuns);
    return compareModels(rows, CONFIG.limits.evalModelRows);
  },
});

export const get = memberQuery({
  args: { runId: v.id("evalRuns") },
  handler: async (ctx, { runId }) => ctx.db.get(runId),
});

export const latest = memberQuery({
  args: { layer: vEvalLayer, mode: vEvalMode },
  handler: async (ctx, { layer, mode }) =>
    ctx.db
      .query("evalRuns")
      .withIndex("by_tenant_layer_mode", (q) => q.eq("tenantId", ctx.tenantId).eq("layer", layer).eq("mode", mode))
      .order("desc")
      .first(),
});

export const fieldHistory = memberQuery({
  args: { path: v.string(), layer: vEvalLayer, mode: vEvalMode },
  handler: async (ctx, { path, layer, mode }) => {
    const rows = await ctx.db
      .query("evalRuns")
      .withIndex("by_tenant_layer_mode", (q) => q.eq("tenantId", ctx.tenantId).eq("layer", layer).eq("mode", mode))
      .order("desc")
      .take(CONFIG.limits.listEvalRuns);
    return rows
      .map((r) => {
        const f = r.perField.find((x) => x.path === path);
        return { runId: r._id, startedAt: r.startedAt, gitSha: r.gitSha, precision: f?.precision ?? null, recall: f?.recall ?? null };
      })
      .reverse();
  },
});
