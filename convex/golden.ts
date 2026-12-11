import { v } from "convex/values";
import { CONFIG } from "../src/config";
import {
  assertRemovable,
  candidatesFromFields,
  cleanReviewer,
  planAdd,
  planImport,
  rowKey,
  sampleKeyForSha,
  verifyChange,
} from "../src/lib/golden";
import { DOC_TYPES } from "../src/lib/types";
import { memberMutation, memberQuery, serviceMutation, serviceQuery, type Caller } from "./lib/guard";
import { vDocType, vGoldenStatus } from "./schema";

const { limits } = CONFIG;

function reviewerName({ user }: Caller, declared: string): string {
  return cleanReviewer(user.name ?? user.login ?? declared);
}

export const list = memberQuery({
  args: { sample: v.optional(v.string()), verified: v.optional(v.boolean()) },
  handler: async (ctx, { sample, verified }) => {
    const take = limits.listGoldenLabels;
    if (sample !== undefined) {
      const rows = await ctx.db
        .query("goldenLabels")
        .withIndex("by_tenant_sample_path", (q) => q.eq("tenantId", ctx.tenantId).eq("sample", sample))
        .take(take);
      return rows.filter((r) => verified === undefined || r.verified === verified);
    }
    if (verified !== undefined) {
      return ctx.db
        .query("goldenLabels")
        .withIndex("by_tenant_verified", (q) => q.eq("tenantId", ctx.tenantId).eq("verified", verified))
        .order("desc")
        .take(take);
    }
    return ctx.db
      .query("goldenLabels")
      .withIndex("by_tenant", (q) => q.eq("tenantId", ctx.tenantId))
      .order("desc")
      .take(take);
  },
});

export const verifiedForSample = serviceQuery({
  args: { sample: v.string() },
  handler: async (ctx, { sample }) => {
    const rows = await ctx.db
      .query("goldenLabels")
      .withIndex("by_tenant_sample_path", (q) => q.eq("tenantId", ctx.tenantId).eq("sample", sample))
      .take(limits.listGoldenLabels);
    return rows.filter((r) => r.verified);
  },
});

export const verifiedPage = serviceQuery({
  args: { cursor: v.union(v.string(), v.null()) },
  handler: async (ctx, { cursor }) =>
    ctx.db
      .query("goldenLabels")
      .withIndex("by_tenant_verified", (q) => q.eq("tenantId", ctx.tenantId).eq("verified", true))
      .paginate({ numItems: limits.listGoldenLabels, cursor }),
});

export const addFromReview = memberMutation({
  args: { jobId: v.id("jobs"), paths: v.array(v.string()), reviewer: v.string() },
  handler: async (ctx, { jobId, paths, reviewer }) => {
    const by = reviewerName(ctx.caller, reviewer);
    if (paths.length === 0) throw new Error("Check at least one field.");
    if (paths.length > limits.listGoldenLabels) throw new Error(`Check at most ${limits.listGoldenLabels} fields.`);
    const job = await ctx.db.get(jobId);
    const docType = DOC_TYPES.find((t) => t === job?.docType);
    if (!job || !job.fields || !docType) throw new Error("The document has no extracted fields.");
    const sample = sampleKeyForSha(job.sha256);
    const existing = await ctx.db
      .query("goldenLabels")
      .withIndex("by_tenant_sample_path", (q) => q.eq("tenantId", ctx.tenantId).eq("sample", sample))
      .take(limits.maxGoldenPerSample + 1);
    const { candidates, skipped } = candidatesFromFields(job.fields, paths);
    const plan = planAdd(
      existing.map((e) => ({ id: e._id, path: e.path, verified: e.verified })),
      candidates,
    );
    const now = Date.now();
    for (const c of plan.insert) {
      await ctx.db.insert("goldenLabels", { ...c, tenantId: ctx.tenantId, sample, jobId, docType, verified: false, createdBy: by, createdAt: now });
    }
    for (const u of plan.update) {
      await ctx.db.patch(u.id, { ...u.candidate, jobId, createdBy: by, createdAt: now });
    }
    return { added: plan.insert.length, updated: plan.update.length, skipped: [...skipped, ...plan.skipped] };
  },
});

export const setVerified = memberMutation({
  args: { labelId: v.id("goldenLabels"), verified: v.boolean(), reviewer: v.string() },
  handler: async (ctx, { labelId, verified, reviewer }) => {
    const row = await ctx.db.get(labelId);
    if (!row) throw new Error("Label not found.");
    const by = reviewerName(ctx.caller, reviewer);
    const change = verifyChange(row, verified, by, Date.now());
    if (change === null) return { changed: false };
    await ctx.db.replace(labelId, {
      tenantId: ctx.tenantId,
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

export const remove = memberMutation({
  args: { labelId: v.id("goldenLabels"), reviewer: v.string() },
  handler: async (ctx, { labelId, reviewer }) => {
    reviewerName(ctx.caller, reviewer);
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

export const importDrafts = serviceMutation({
  args: {
    files: v.array(v.object({ sample: v.string(), docType: vDocType, note: v.optional(v.string()), labels: v.array(vImportLabel) })),
  },
  handler: async (ctx, { files }) => {
    if (files.length > limits.maxGoldenExportPages) throw new Error("Too many label files in one import.");
    const keys = new Set<string>();
    for (const f of files) {
      const rows = await ctx.db
        .query("goldenLabels")
        .withIndex("by_tenant_sample_path", (q) => q.eq("tenantId", ctx.tenantId).eq("sample", f.sample))
        .take(limits.maxGoldenPerSample + 1);
      for (const r of rows) keys.add(rowKey(r.sample, r.path));
    }
    const plan = planImport(files, keys);
    const now = Date.now();
    for (const r of plan.insert) {
      await ctx.db.insert("goldenLabels", { ...r, tenantId: ctx.tenantId, verified: false, createdBy: "import", createdAt: now });
    }
    return { inserted: plan.insert.length, skipped: plan.skipped };
  },
});
