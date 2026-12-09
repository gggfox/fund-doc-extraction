import { v } from "convex/values";
import { CONFIG } from "../src/config";
import {
  assertRemovable,
  authorizeImport,
  candidatesFromFields,
  cleanReviewer,
  planAdd,
  planImport,
  rowKey,
  sampleKeyForSha,
  verifyChange,
} from "../src/lib/golden";
import { DOC_TYPES } from "../src/lib/types";
import type { QueryCtx } from "./_generated/server";
import { mutation, query } from "./_generated/server";
import { convexEnv } from "./env";
import { vDocType, vGoldenStatus } from "./schema";

const { limits } = CONFIG;

async function reviewerName(ctx: { auth: QueryCtx["auth"] }, declared: string): Promise<string> {
  const identity = await ctx.auth.getUserIdentity();
  return cleanReviewer(identity?.name ?? identity?.email ?? declared);
}

export const list = query({
  args: { sample: v.optional(v.string()), verified: v.optional(v.boolean()) },
  handler: async (ctx, { sample, verified }) => {
    const take = limits.listGoldenLabels;
    if (sample !== undefined) {
      const rows = await ctx.db
        .query("goldenLabels")
        .withIndex("by_sample_path", (q) => q.eq("sample", sample))
        .take(take);
      return rows.filter((r) => verified === undefined || r.verified === verified);
    }
    if (verified !== undefined) {
      return ctx.db
        .query("goldenLabels")
        .withIndex("by_verified", (q) => q.eq("verified", verified))
        .order("desc")
        .take(take);
    }
    return ctx.db.query("goldenLabels").order("desc").take(take);
  },
});

export const verifiedForSample = query({
  args: { sample: v.string() },
  handler: async (ctx, { sample }) => {
    const rows = await ctx.db
      .query("goldenLabels")
      .withIndex("by_sample_path", (q) => q.eq("sample", sample))
      .take(limits.listGoldenLabels);
    return rows.filter((r) => r.verified);
  },
});

export const verifiedPage = query({
  args: { cursor: v.union(v.string(), v.null()) },
  handler: async (ctx, { cursor }) =>
    ctx.db
      .query("goldenLabels")
      .withIndex("by_verified", (q) => q.eq("verified", true))
      .paginate({ numItems: limits.listGoldenLabels, cursor }),
});

export const addFromReview = mutation({
  args: { jobId: v.id("jobs"), paths: v.array(v.string()), reviewer: v.string() },
  handler: async (ctx, { jobId, paths, reviewer }) => {
    const by = await reviewerName(ctx, reviewer);
    if (paths.length === 0) throw new Error("Check at least one field.");
    if (paths.length > limits.listGoldenLabels) throw new Error(`Check at most ${limits.listGoldenLabels} fields.`);
    const job = await ctx.db.get(jobId);
    const docType = DOC_TYPES.find((t) => t === job?.docType);
    if (!job || !job.fields || !docType) throw new Error("The document has no extracted fields.");
    const sample = sampleKeyForSha(job.sha256);
    const existing = await ctx.db
      .query("goldenLabels")
      .withIndex("by_sample_path", (q) => q.eq("sample", sample))
      .take(limits.maxGoldenPerSample + 1);
    const { candidates, skipped } = candidatesFromFields(job.fields, paths);
    const plan = planAdd(
      existing.map((e) => ({ id: e._id, path: e.path, verified: e.verified })),
      candidates,
    );
    const now = Date.now();
    for (const c of plan.insert) {
      await ctx.db.insert("goldenLabels", { ...c, sample, jobId, docType, verified: false, createdBy: by, createdAt: now });
    }
    for (const u of plan.update) {
      await ctx.db.patch(u.id, { ...u.candidate, jobId, createdBy: by, createdAt: now });
    }
    return { added: plan.insert.length, updated: plan.update.length, skipped: [...skipped, ...plan.skipped] };
  },
});

export const setVerified = mutation({
  args: { labelId: v.id("goldenLabels"), verified: v.boolean(), reviewer: v.string() },
  handler: async (ctx, { labelId, verified, reviewer }) => {
    const row = await ctx.db.get(labelId);
    if (!row) throw new Error("Label not found.");
    const by = await reviewerName(ctx, reviewer);
    const change = verifyChange(row, verified, by, Date.now());
    if (change === null) return { changed: false };
    await ctx.db.replace(labelId, {
      sample: row.sample,
      ...(row.jobId ? { jobId: row.jobId } : {}),
      docType: row.docType,
      path: row.path,
      status: row.status,
      value: row.value,
      ...(row.page === undefined ? {} : { page: row.page }),
      ...(row.quote === undefined ? {} : { quote: row.quote }),
      ...(row.note === undefined ? {} : { note: row.note }),
      createdBy: row.createdBy,
      createdAt: row.createdAt,
      ...change,
    });
    return { changed: true };
  },
});

export const remove = mutation({
  args: { labelId: v.id("goldenLabels"), reviewer: v.string() },
  handler: async (ctx, { labelId, reviewer }) => {
    await reviewerName(ctx, reviewer);
    const row = await ctx.db.get(labelId);
    if (!row) throw new Error("Label not found.");
    assertRemovable(row);
    await ctx.db.delete(labelId);
  },
});

const vImportLabel = v.object({
  path: v.string(),
  status: vGoldenStatus,
  value: v.optional(v.any()),
  quote: v.optional(v.string()),
  page: v.optional(v.number()),
  verified: v.optional(v.boolean()),
  note: v.optional(v.string()),
});

export const importDrafts = mutation({
  args: {
    token: v.string(),
    files: v.array(v.object({ sample: v.string(), docType: vDocType, note: v.optional(v.string()), labels: v.array(vImportLabel) })),
  },
  handler: async (ctx, { token, files }) => {
    authorizeImport(token, convexEnv().EVAL_INGEST_TOKEN);
    if (files.length > limits.maxGoldenExportPages) throw new Error("Too many label files in one import.");
    const keys = new Set<string>();
    for (const f of files) {
      const rows = await ctx.db
        .query("goldenLabels")
        .withIndex("by_sample_path", (q) => q.eq("sample", f.sample))
        .take(limits.maxGoldenPerSample + 1);
      for (const r of rows) keys.add(rowKey(r.sample, r.path));
    }
    const plan = planImport(files, keys);
    const now = Date.now();
    for (const r of plan.insert) {
      await ctx.db.insert("goldenLabels", { ...r, verified: false, createdBy: "import", createdAt: now });
    }
    return { inserted: plan.insert.length, skipped: plan.skipped };
  },
});
