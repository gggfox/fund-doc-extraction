import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";
import { DOC_STATUSES } from "../src/lib/docStatus";
import { STAGES } from "../src/lib/stages/types";
import { DOC_TYPES, EXTRACTABLE_DOC_TYPES } from "../src/lib/types";
import { PACKET_STATUSES } from "../src/lib/packet";
import { ROLES } from "../src/lib/access";

export const jobStatus = v.union(...DOC_STATUSES.map((s) => v.literal(s)));

export const vPacketStatus = v.union(...PACKET_STATUSES.map((s) => v.literal(s)));
export const vPageRange = v.object({ start: v.number(), end: v.number() });

export const vStage = v.union(...STAGES.map((s) => v.literal(s)));
export const vDocType = v.union(...DOC_TYPES.map((t) => v.literal(t)));
export const vExtractableDocType = v.union(...EXTRACTABLE_DOC_TYPES.map((t) => v.literal(t)));

export const vUsage = v.object({
  promptTokens: v.number(),
  completionTokens: v.number(),
  cachedTokens: v.number(),
  costUsd: v.union(v.number(), v.null()),
  costNote: v.optional(v.string()),
});

export const vBbox = v.object({ l: v.number(), t: v.number(), r: v.number(), b: v.number() });
export const vEvidenceBox = v.object({ page: v.number(), l: v.number(), t: v.number(), r: v.number(), b: v.number() });

export const vBlock = v.object({
  kind: v.union(v.literal("text"), v.literal("heading"), v.literal("table")),
  text: v.string(),
  bbox: vBbox,
  endPage: v.optional(v.number()),
});

export const vCell = v.object({
  row: v.number(),
  col: v.number(),
  rowSpan: v.number(),
  colSpan: v.number(),
  text: v.string(),
  header: v.boolean(),
});

export const vTable = v.object({
  endPage: v.number(),
  rows: v.number(),
  cols: v.number(),
  cells: v.array(vCell),
  bbox: v.optional(vBbox),
});

export const vGuard = v.object({ name: v.string(), passed: v.boolean(), detail: v.optional(v.string()) });

const vMaybe = v.union(v.number(), v.null());

export const vEvalField = v.object({
  path: v.string(),
  labels: v.number(),
  expected: v.number(),
  predicted: v.number(),
  correct: v.number(),
  abstainOk: v.number(),
  pageChecked: v.number(),
  pageCorrect: v.number(),
  precision: vMaybe,
  recall: vMaybe,
  accuracy: vMaybe,
  pageAccuracy: vMaybe,
});

export const vEvalTotal = v.object({
  labels: v.number(),
  expected: v.number(),
  predicted: v.number(),
  correct: v.number(),
  abstainOk: v.number(),
  pageChecked: v.number(),
  pageCorrect: v.number(),
  precision: vMaybe,
  recall: vMaybe,
  accuracy: vMaybe,
  pageAccuracy: vMaybe,
});

export const vEvalCase = v.object({
  name: v.string(),
  status: v.string(),
  statusOk: v.boolean(),
  issues: v.number(),
  precision: vMaybe,
  recall: vMaybe,
  costUsd: vMaybe,
  promptTokens: v.number(),
  completionTokens: v.number(),
  latencyMs: v.number(),
});

export const vEvalConfusion = v.object({ expected: vDocType, predicted: vDocType, count: v.number() });

export const vEvalDiff = v.object({
  kind: v.union(v.literal("field"), v.literal("case")),
  key: v.string(),
  metric: v.string(),
  before: v.union(v.number(), v.string(), v.null()),
  after: v.union(v.number(), v.string(), v.null()),
});

export const vModelSet = v.object({ classify: v.string(), extract: v.string() });

export const vEvalLayer = v.union(v.literal("ci"), v.literal("local"));
export const vEvalMode = v.union(v.literal("recorded"), v.literal("live"));

export const vGoldenStatus = v.union(v.literal("found"), v.literal("not_found"), v.literal("ambiguous"));

export const vRole = v.union(...ROLES.map((r) => v.literal(r)));

export const vStepState = v.union(v.literal("running"), v.literal("succeeded"), v.literal("failed"));

export default defineSchema({
  users: defineTable({
    name: v.optional(v.string()),
    login: v.optional(v.string()),
    githubId: v.optional(v.string()),
    role: v.optional(vRole),
    testUser: v.optional(v.boolean()),
  })
    .index("by_github_id", ["githubId"])
    .index("by_login", ["login"]),

  jobs: defineTable({
    storageId: v.id("_storage"),
    filename: v.string(),
    sha256: v.string(),
    status: jobStatus,
    stage: v.optional(v.string()),
    workflowId: v.optional(v.string()),
    parentDocumentId: v.optional(v.id("jobs")),
    pageRange: v.optional(vPageRange),
    packetStatus: v.optional(vPacketStatus),
    usage: v.optional(vUsage),
    error: v.optional(v.string()),
    docType: v.optional(v.string()),
    classification: v.optional(v.any()),
    fields: v.optional(v.any()),
    issues: v.optional(v.any()),
    pageCount: v.optional(v.number()),
    latestRunId: v.optional(v.id("extractionRuns")),
    evalScore: v.optional(v.any()),
    dedupeHits: v.optional(v.number()),
  })
    .index("by_sha256", ["sha256"])
    .index("by_status", ["status"])
    .index("by_workflow", ["workflowId"])
    .index("by_parent", ["parentDocumentId"]),

  modelConfig: defineTable({
    step: v.union(v.literal("classify"), v.literal("extract")),
    model: v.string(),
    contextTokens: v.number(),
    updatedAt: v.number(),
  }).index("by_step", ["step"]),

  pages: defineTable({
    jobId: v.id("jobs"),
    page: v.number(),
    text: v.string(),
    width: v.optional(v.number()),
    height: v.optional(v.number()),
    blocks: v.optional(v.array(vBlock)),
    tables: v.optional(v.array(vTable)),
  }).index("by_job", ["jobId"]),

  extractionRuns: defineTable({
    jobId: v.id("jobs"),
    docType: v.string(),
    promptVersion: v.string(),
    schemaVersion: v.number(),
    promptHash: v.optional(v.string()),
    schemaHash: v.optional(v.string()),
    models: vModelSet,
    status: v.union(v.literal("complete"), v.literal("needs_review")),
    classification: v.any(),
    fields: v.any(),
    issues: v.any(),
    usage: vUsage,
    validationRetries: v.number(),
    latencyMs: v.optional(v.number()),
    idempotencyKey: v.optional(v.string()),
  })
    .index("by_job", ["jobId"])
    .index("by_idempotency_key", ["idempotencyKey"]),

  stepRuns: defineTable({
    jobId: v.id("jobs"),
    workflowId: v.string(),
    step: vStage,
    state: vStepState,
    attempts: v.number(),
    startedAt: v.number(),
    finishedAt: v.optional(v.number()),
    durationMs: v.optional(v.number()),
    guards: v.array(vGuard),
    idempotentHits: v.number(),
    model: v.optional(v.string()),
    promptVersion: v.optional(v.string()),
    contextPath: v.optional(v.string()),
    usage: v.optional(vUsage),
    error: v.optional(v.string()),
  }).index("by_job_step", ["jobId", "workflowId", "step"]),

  fieldEvidence: defineTable({
    runId: v.id("extractionRuns"),
    jobId: v.id("jobs"),
    path: v.string(),
    value: v.any(),
    status: v.string(),
    quote: v.optional(v.string()),
    page: v.optional(v.number()),
    bbox: v.optional(vEvidenceBox),
    confidence: v.number(),
    guards: v.optional(v.array(vGuard)),
  }).index("by_run", ["runId"]),

  evalRuns: defineTable({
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
    costUsd: vMaybe,
    costUnknownCases: v.optional(v.number()),
    avgLatencyMs: v.number(),
    maxLatencyMs: v.number(),
    confusion: v.optional(v.array(vEvalConfusion)),
    gate: v.object({ passed: v.boolean(), problems: v.array(v.string()) }),
    diffs: v.array(vEvalDiff),
    previousRunId: v.optional(v.id("evalRuns")),
  }).index("by_layer_mode", ["layer", "mode"]),

  evalCases: defineTable({
    sha256: v.string(),
    jobId: v.id("jobs"),
    docType: v.string(),
    path: v.string(),
    expected: v.any(),
    original: v.any(),
  }).index("by_sha256", ["sha256"]),

  goldenLabels: defineTable({
    sample: v.string(),
    jobId: v.optional(v.id("jobs")),
    docType: vDocType,
    path: v.string(),
    status: vGoldenStatus,
    value: v.any(),
    page: v.optional(v.number()),
    quote: v.optional(v.string()),
    note: v.optional(v.string()),
    verified: v.boolean(),
    verifiedBy: v.optional(v.string()),
    verifiedAt: v.optional(v.number()),
    createdBy: v.string(),
    createdAt: v.number(),
  })
    .index("by_sample_path", ["sample", "path"])
    .index("by_verified", ["verified"]),
});
