import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";
import { DOC_STATUSES } from "../src/lib/docStatus";
import { STAGES } from "../src/lib/stages/types";
import { DOC_TYPES, EXTRACTABLE_DOC_TYPES } from "../src/lib/types";
import { PACKET_STATUSES } from "../src/lib/packet";
import { ROLES } from "../src/lib/access";
import { ALL_VARIANTS } from "../src/lib/lpaVariant";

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

export const vFormVariant = v.union(...ALL_VARIANTS.map((t) => v.literal(t)));
export const vVariantCell = v.object({ expected: vFormVariant, predicted: vFormVariant, count: v.number() });

export const vEvalDiff = v.object({
  kind: v.union(v.literal("field"), v.literal("case")),
  key: v.string(),
  metric: v.string(),
  before: v.union(v.number(), v.string(), v.null()),
  after: v.union(v.number(), v.string(), v.null()),
});

export const vModelSet = v.object({ classify: v.string(), extract: v.string(), verify: v.optional(v.string()) });

export const vModelStep = v.union(v.literal("classify"), v.literal("extract"), v.literal("verify"));

export const vEvalLayer = v.union(v.literal("ci"), v.literal("local"));
export const vEvalMode = v.union(v.literal("recorded"), v.literal("live"));

export const vGoldenStatus = v.union(v.literal("found"), v.literal("not_found"), v.literal("ambiguous"));

export const vRole = v.union(...ROLES.map((r) => v.literal(r)));

export const vStepState = v.union(v.literal("running"), v.literal("succeeded"), v.literal("failed"));

const tenantId = v.id("tenants");
const optionalTenantId = v.optional(tenantId);

export const vRefEdge = v.object({
  type: v.union(v.literal("defines"), v.literal("uses"), v.literal("subject-to"), v.literal("overrides")),
  from: v.string(),
  to: v.string(),
  scope: v.optional(v.union(v.literal("one_lp"), v.literal("all_lps"))),
  precedence: v.optional(v.number()),
});

export const vRefNode = v.object({ sectionId: v.string(), title: v.string(), start: v.number(), end: v.number() });

export default defineSchema({
  tenants: defineTable({
    slug: v.string(),
    name: v.string(),
    createdAt: v.number(),
  }).index("by_slug", ["slug"]),

  users: defineTable({
    tenantId: optionalTenantId,
    name: v.optional(v.string()),
    login: v.optional(v.string()),
    githubId: v.optional(v.string()),
    role: v.optional(vRole),
    testUser: v.optional(v.boolean()),
  })
    .index("by_tenant", ["tenantId"])
    .index("by_github_id", ["githubId"])
    .index("by_login", ["login"]),

  jobs: defineTable({
    tenantId,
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
    errorCode: v.optional(v.string()),
    docType: v.optional(v.string()),
    classification: v.optional(v.any()),
    fields: v.optional(v.any()),
    issues: v.optional(v.any()),
    pageCount: v.optional(v.number()),
    latestRunId: v.optional(v.id("extractionRuns")),
    evalScore: v.optional(v.any()),
    dedupeHits: v.optional(v.number()),
    formVariant: v.optional(vFormVariant),
  })
    .index("by_tenant", ["tenantId"])
    .index("by_tenant_sha256", ["tenantId", "sha256"])
    .index("by_tenant_status", ["tenantId", "status"])
    .index("by_tenant_parent", ["tenantId", "parentDocumentId"])
    .index("by_storage", ["storageId"]),

  modelConfig: defineTable({
    tenantId,
    step: vModelStep,
    model: v.string(),
    contextTokens: v.number(),
    updatedAt: v.number(),
  }).index("by_tenant_step", ["tenantId", "step"]),

  modelConfigLog: defineTable({
    tenantId,
    step: vModelStep,
    oldModel: v.string(),
    newModel: v.string(),
    changedBy: v.union(v.id("users"), v.null()),
    changedByName: v.string(),
    changedAt: v.number(),
  }).index("by_tenant_changed_at", ["tenantId", "changedAt"]),

  pages: defineTable({
    tenantId,
    jobId: v.id("jobs"),
    page: v.number(),
    text: v.string(),
    width: v.optional(v.number()),
    height: v.optional(v.number()),
    blocks: v.optional(v.array(vBlock)),
    tables: v.optional(v.array(vTable)),
    footers: v.optional(v.array(v.string())),
    scanned: v.optional(v.boolean()),
    ocrConfidence: v.optional(v.number()),
  }).index("by_tenant_job", ["tenantId", "jobId"]),

  extractionRuns: defineTable({
    tenantId,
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
    formVariant: v.optional(vFormVariant),
  })
    .index("by_tenant", ["tenantId"])
    .index("by_tenant_job", ["tenantId", "jobId"])
    .index("by_tenant_idempotency_key", ["tenantId", "idempotencyKey"]),

  stepRuns: defineTable({
    tenantId,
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
    errorCode: v.optional(v.string()),
    checkpoint: v.optional(v.any()),
    resumed: v.optional(v.boolean()),
  })
    .index("by_tenant_job_step", ["tenantId", "jobId", "workflowId", "step"])
    .index("by_tenant_started", ["tenantId", "startedAt"])
    .index("by_tenant_state_started", ["tenantId", "state", "startedAt"])
    .index("by_tenant_step_started", ["tenantId", "step", "startedAt"])
    .index("by_tenant_step_state_started", ["tenantId", "step", "state", "startedAt"]),

  referenceNodes: defineTable({
    tenantId,
    jobId: v.id("jobs"),
    ...vRefNode.fields,
  }).index("by_tenant_job", ["tenantId", "jobId"]),

  referenceEdges: defineTable({
    tenantId,
    jobId: v.id("jobs"),
    ...vRefEdge.fields,
  }).index("by_tenant_job", ["tenantId", "jobId"]),

  fieldEvidence: defineTable({
    tenantId,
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
  }).index("by_tenant_run", ["tenantId", "runId"]),

  evalRuns: defineTable({
    tenantId,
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
    variantConfusion: v.optional(v.array(vVariantCell)),
    gate: v.object({ passed: v.boolean(), problems: v.array(v.string()) }),
    diffs: v.array(vEvalDiff),
    previousRunId: v.optional(v.id("evalRuns")),
  })
    .index("by_tenant", ["tenantId"])
    .index("by_tenant_layer_mode", ["tenantId", "layer", "mode"]),

  evalCases: defineTable({
    tenantId,
    sha256: v.string(),
    jobId: v.id("jobs"),
    docType: v.string(),
    path: v.string(),
    expected: v.any(),
    original: v.any(),
  }).index("by_tenant_sha256", ["tenantId", "sha256"]),

  goldenLabels: defineTable({
    tenantId,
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
    .index("by_tenant", ["tenantId"])
    .index("by_tenant_sample_path", ["tenantId", "sample", "path"])
    .index("by_tenant_verified", ["tenantId", "verified"]),
});
