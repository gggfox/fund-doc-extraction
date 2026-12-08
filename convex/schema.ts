import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";

export const jobStatus = v.union(
  v.literal("queued"),
  v.literal("running"),
  v.literal("complete"),
  v.literal("needs_review"),
  v.literal("failed"),
);

export const vUsage = v.object({
  promptTokens: v.number(),
  completionTokens: v.number(),
  cachedTokens: v.number(),
  costUsd: v.number(),
});

export default defineSchema({
  jobs: defineTable({
    storageId: v.id("_storage"),
    filename: v.string(),
    sha256: v.string(),
    status: jobStatus,
    stage: v.optional(v.string()),
    workflowId: v.optional(v.string()),
    parentDocumentId: v.optional(v.id("jobs")),
    usage: v.optional(vUsage),
    error: v.optional(v.string()),
    docType: v.optional(v.string()),
    classification: v.optional(v.any()),
    fields: v.optional(v.any()),
    issues: v.optional(v.any()),
    pageCount: v.optional(v.number()),
    latestRunId: v.optional(v.id("extractionRuns")),
    evalScore: v.optional(v.any()),
  })
    .index("by_sha256", ["sha256"])
    .index("by_workflow", ["workflowId"]),

  pages: defineTable({ jobId: v.id("jobs"), page: v.number(), text: v.string() }).index("by_job", ["jobId"]),

  extractionRuns: defineTable({
    jobId: v.id("jobs"),
    docType: v.string(),
    promptVersion: v.string(),
    schemaVersion: v.number(),
    models: v.object({ classify: v.string(), extract: v.string() }),
    status: v.union(v.literal("complete"), v.literal("needs_review")),
    classification: v.any(),
    fields: v.any(),
    issues: v.any(),
    usage: vUsage,
    validationRetries: v.number(),
  }).index("by_job", ["jobId"]),

  fieldEvidence: defineTable({
    runId: v.id("extractionRuns"),
    jobId: v.id("jobs"),
    path: v.string(),
    value: v.any(),
    status: v.string(),
    quote: v.optional(v.string()),
    page: v.optional(v.number()),
    confidence: v.number(),
  }).index("by_run", ["runId"]),

  evalCases: defineTable({
    sha256: v.string(),
    jobId: v.id("jobs"),
    docType: v.string(),
    path: v.string(),
    expected: v.any(),
    original: v.any(),
  }).index("by_sha256", ["sha256"]),
});
