import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";

export const jobStatus = v.union(
  v.literal("queued"),
  v.literal("running"),
  v.literal("complete"),
  v.literal("needs_review"),
  v.literal("failed"),
);

export default defineSchema({
  jobs: defineTable({
    storageId: v.id("_storage"),
    filename: v.string(),
    sha256: v.string(),
    status: jobStatus,
    attempts: v.number(),
    error: v.optional(v.string()),
    docType: v.optional(v.string()),
    classification: v.optional(v.any()),
    fields: v.optional(v.any()),
    issues: v.optional(v.any()),
    pageCount: v.optional(v.number()),
  }).index("by_sha256", ["sha256"]),
});
