import { registerCore, sessionIdentity } from "@convex-dev/auth/test";
import { registerPassword } from "@convex-dev/auth/components/password/test";
import { registerUsername } from "@convex-dev/auth/components/username/test";
import workflow from "@convex-dev/workflow/test";
import { convexTest } from "convex-test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api, internal } from "../convex/_generated/api";
import type { Id } from "../convex/_generated/dataModel";
import schema from "../convex/schema";
import { CONFIG } from "../src/config";
import { approvalStats } from "../src/lib/approvalStats";
import { rollupCosts } from "../src/lib/costRollup";
import { compareModels } from "../src/lib/evalModels";
import { ZERO_USAGE } from "../src/lib/llm";

const modules = import.meta.glob("../convex/**/*.*s");
const PASSWORD = "correct horse battery staple";
const TOKEN = "service-token-for-tests";
const MODELS = { classify: "openai/gpt-4o-mini", extract: "openai/gpt-4o" };
const B_MODEL = "vendor/tenant-b-model";

function setup() {
  const t = convexTest(schema, modules);
  registerCore(t);
  registerPassword(t);
  registerUsername(t);
  workflow.register(t);
  return t;
}

type T = ReturnType<typeof setup>;

async function member(t: T, username: string, tenantId: Id<"tenants">) {
  const result = await t.mutation(api.auth.signUpWithUsernamePassword, { username, password: PASSWORD });
  if (result.status !== "complete") throw new Error(`Sign-up failed: ${JSON.stringify(result)}`);
  const userId = await t.run(async (ctx) => {
    const last = (await ctx.db.query("users").collect()).at(-1);
    if (!last) throw new Error("No user row.");
    await ctx.db.patch(last._id, { tenantId, role: "member", testUser: false });
    return last._id;
  });
  return { userId, as: t.withIdentity(sessionIdentity(result.tokens)) };
}

const pdf = (text: string) => new Blob([`%PDF-1.4 ${text}`], { type: "application/pdf" });

const total = { labels: 1, expected: 1, predicted: 1, correct: 1, abstainOk: 0, pageChecked: 0, pageCorrect: 0, precision: 1, recall: 1, accuracy: 1, pageAccuracy: null };

async function seedTenant(t: T, tenantId: Id<"tenants">, label: string) {
  return t.run(async (ctx) => {
    const storageId = await ctx.storage.store(pdf(label));
    const meta = await ctx.db.system.get("_storage", storageId);
    if (!meta) throw new Error("No storage row.");
    const fields = { carry_pct: { value: 20, status: "found", evidence: { quote: "20%", page: 1 }, confidence: 0.9 } };
    const jobId = await ctx.db.insert("jobs", {
      tenantId,
      storageId,
      filename: `${label}.pdf`,
      sha256: meta.sha256,
      status: "needs_review",
      docType: "lpa",
      fields,
      issues: [],
      workflowId: "wf",
    });
    const childId = await ctx.db.insert("jobs", { tenantId, storageId, filename: `${label}-child.pdf`, sha256: `${meta.sha256}:1`, status: "parsing", parentDocumentId: jobId });
    await ctx.db.insert("pages", { tenantId, jobId, page: 1, text: `${label} secret page` });
    const run = { tenantId, jobId, docType: "lpa", promptVersion: "p1", schemaVersion: 1, models: MODELS, status: "needs_review" as const, classification: {}, fields, issues: [], usage: { ...ZERO_USAGE, costUsd: 1 }, validationRetries: 0, idempotencyKey: `${meta.sha256}:key` };
    const runId = await ctx.db.insert("extractionRuns", run);
    const otherRunId = await ctx.db.insert("extractionRuns", { ...run, promptVersion: "p2", idempotencyKey: `${meta.sha256}:key2` });
    await ctx.db.patch(jobId, { latestRunId: runId });
    await ctx.db.insert("fieldEvidence", { tenantId, runId, jobId, path: "carry_pct", value: 20, status: "found", bbox: { page: 1, l: 0, t: 0, r: 1, b: 1 }, confidence: 0.9 });
    await ctx.db.insert("stepRuns", { tenantId, jobId, workflowId: "wf", step: "parse", state: "running", attempts: 1, startedAt: 1, guards: [], idempotentHits: 0 });
    await ctx.db.insert("evalCases", { tenantId, sha256: meta.sha256, jobId, docType: "lpa", path: "carry_pct", expected: 20, original: 19 });
    const labelId = await ctx.db.insert("goldenLabels", { tenantId, sample: label, jobId, docType: "lpa", path: "carry_pct", status: "found", value: 20, verified: false, createdBy: label, createdAt: 1 });
    const evalRunId = await ctx.db.insert("evalRuns", {
      tenantId,
      startedAt: 1,
      gitSha: label,
      layer: "ci",
      mode: "recorded",
      promptVersion: "p1",
      schemaVersions: {},
      models: MODELS,
      perField: [{ path: "carry_pct", ...total }],
      total,
      cases: [],
      costUsd: 0,
      avgLatencyMs: 1,
      maxLatencyMs: 1,
      gate: { passed: true, problems: [] },
      diffs: [],
    });
    await ctx.db.insert("modelConfig", { tenantId, step: "extract", model: B_MODEL, contextTokens: 128_000, updatedAt: 1 });
    return { storageId, sha256: meta.sha256, jobId, childId, runId, otherRunId, labelId, evalRunId };
  });
}

async function twoTenants() {
  const t = setup();
  const [tenantA, tenantB] = await Promise.all([
    t.mutation(internal.tenants.create, { slug: "fund-a", name: "Fund A" }),
    t.mutation(internal.tenants.create, { slug: "fund-b", name: "Fund B" }),
  ]);
  const a = await member(t, "alice", tenantA);
  const b = await member(t, "bob", tenantB);
  const bRows = await seedTenant(t, tenantB, "fund-b");
  return { t, tenantA, tenantB, a, b, bRows };
}

describe("tenant isolation", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubEnv("ENVIRONMENT", "e2e");
    vi.stubEnv("CONVEX_CLOUD_URL", "http://127.0.0.1:3210");
    vi.stubEnv("EVAL_INGEST_TOKEN", TOKEN);
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.useRealTimers();
  });

  it("shows tenant B its own rows, so the seed is visible to its owner", async () => {
    const { b, bRows } = await twoTenants();
    expect((await b.as.query(api.jobs.list, {})).map((j) => j._id)).toContain(bRows.jobId);
    expect(await b.as.query(api.jobs.get, { jobId: bRows.jobId })).not.toBeNull();
    expect(await b.as.query(api.views.pages, { jobId: bRows.jobId })).toHaveLength(1);
    expect(await b.as.query(api.evals.list, {})).toHaveLength(1);
    expect(await b.as.query(api.golden.list, {})).toHaveLength(1);
    expect((await b.as.query(api.modelConfig.current, {})).find((s) => s.step === "extract")?.model).toBe(B_MODEL);
  });

  it("does not let tenant A read tenant B documents", async () => {
    const { a, bRows } = await twoTenants();
    const job = { jobId: bRows.jobId };
    expect(await a.as.query(api.jobs.list, {})).toEqual([]);
    expect(await a.as.query(api.jobs.get, job)).toBeNull();
    expect(await a.as.query(api.views.pages, job)).toEqual([]);
    expect(await a.as.query(api.views.runs, {})).toEqual([]);
    expect(await a.as.query(api.views.runsForJob, job)).toEqual([]);
    expect((await a.as.query(api.views.packetChildren, job)).rows).toEqual([]);
    expect(await a.as.query(api.views.evidenceBoxes, job)).toEqual([]);
    expect(await a.as.query(api.views.compare, { a: bRows.runId, b: bRows.otherRunId })).toMatchObject({ ok: false });
    expect(await a.as.query(api.progress.forJob, job)).toBeNull();
    expect(await a.as.query(api.progress.active, {})).toEqual([]);
    expect((await a.as.query(api.queue.summary, {})).groups.every((g) => g.count === 0)).toBe(true);
    expect(await a.as.query(api.costs.rollup, {})).toEqual(rollupCosts([], { nowMs: Date.now(), days: CONFIG.limits.costRollupDays }));
    expect(await a.as.query(api.metrics.approval, {})).toEqual({ ...approvalStats([]), truncated: false });
    expect((await a.as.query(api.modelConfig.current, {})).every((s) => s.model !== B_MODEL)).toBe(true);
  });

  it("does not let tenant A change tenant B documents", async () => {
    const { t, a, bRows } = await twoTenants();
    const job = { jobId: bRows.jobId };
    await expect(a.as.mutation(api.review.correct, { ...job, path: "carry_pct", value: 1 })).rejects.toThrow(/no extracted fields/);
    await expect(a.as.mutation(api.review.approve, job)).rejects.toThrow(/Job not found/);
    await expect(a.as.mutation(api.review.reject, job)).rejects.toThrow(/Job not found/);
    await expect(a.as.mutation(api.jobs.reprocess, job)).rejects.toThrow(/Job not found/);
    await expect(a.as.mutation(api.golden.addFromReview, { ...job, paths: ["carry_pct"], reviewer: "a" })).rejects.toThrow(/no extracted fields/);
    await expect(a.as.mutation(api.golden.setVerified, { labelId: bRows.labelId, verified: true, reviewer: "a" })).rejects.toThrow(/Label not found/);
    await expect(a.as.mutation(api.golden.remove, { labelId: bRows.labelId, reviewer: "a" })).rejects.toThrow(/Label not found/);
    const after = await t.run(async (ctx) => ({ job: await ctx.db.get(bRows.jobId), label: await ctx.db.get(bRows.labelId), cases: (await ctx.db.query("evalCases").collect()).length }));
    expect(after.job).toMatchObject({ status: "needs_review", fields: { carry_pct: { value: 20 } } });
    expect(after.label).toMatchObject({ verified: false });
    expect(after.cases).toBe(1);
  });

  it("does not let tenant A read tenant B eval runs and golden labels", async () => {
    const { a, bRows } = await twoTenants();
    expect(await a.as.query(api.evals.list, {})).toEqual([]);
    expect(await a.as.query(api.evals.overview, {})).toBeNull();
    expect(await a.as.query(api.evals.byModel, {})).toEqual(compareModels([], CONFIG.limits.evalModelRows));
    expect(await a.as.query(api.evals.get, { runId: bRows.evalRunId })).toBeNull();
    expect(await a.as.query(api.evals.latest, { layer: "ci", mode: "recorded" })).toBeNull();
    expect(await a.as.query(api.evals.fieldHistory, { path: "carry_pct", layer: "ci", mode: "recorded" })).toEqual([]);
    expect(await a.as.query(api.golden.list, {})).toEqual([]);
    expect(await a.as.query(api.golden.list, { sample: "fund-b" })).toEqual([]);
    expect(await a.as.query(api.golden.list, { verified: false })).toEqual([]);
  });

  it("does not let an admin of tenant A list or change tenant B users", async () => {
    const { t, a, b } = await twoTenants();
    await t.run(async (ctx) => ctx.db.patch(a.userId, { role: "admin" }));
    expect((await a.as.query(api.users.list, {})).map((u) => u.id)).toEqual([a.userId]);
    await expect(a.as.mutation(api.users.setRole, { userId: b.userId, role: null })).rejects.toThrow(/User not found/);
    expect(await t.run(async (ctx) => ctx.db.get(b.userId))).toMatchObject({ role: "member" });
  });

  it("does not let tenant A register or delete a tenant B file", async () => {
    const { t, a, bRows } = await twoTenants();
    await expect(a.as.mutation(api.jobs.register, { storageId: bRows.storageId, filename: "steal.pdf" })).rejects.toThrow(/File not found/);
    expect(await t.run(async (ctx) => ctx.db.system.get("_storage", bRows.storageId))).not.toBeNull();
    const own = await t.run(async (ctx) => ctx.storage.store(pdf("fund-a")));
    await expect(a.as.mutation(api.jobs.register, { storageId: own, filename: "a.pdf", parentDocumentId: bRows.jobId })).rejects.toThrow(/Job not found/);
    expect(await t.run(async (ctx) => (await ctx.db.query("jobs").collect()).length)).toBe(2);
  });

  it("dedupes a file only inside one tenant", async () => {
    const { t, a, tenantA, bRows } = await twoTenants();
    const same = await t.run(async (ctx) => ctx.storage.store(pdf("fund-b")));
    const first = await a.as.mutation(api.jobs.register, { storageId: same, filename: "same.pdf" });
    expect(first.deduped).toBe(false);
    const job = await t.run(async (ctx) => ctx.db.get(first.jobId));
    expect(job).toMatchObject({ tenantId: tenantA, sha256: bRows.sha256 });
    expect(job?.workflowId).toBeDefined();
    const again = await t.run(async (ctx) => ctx.storage.store(pdf("fund-b")));
    expect(await a.as.mutation(api.jobs.register, { storageId: again, filename: "same.pdf" })).toEqual({ jobId: first.jobId, deduped: true, rescannable: false });
    await t.run(async (ctx) => ctx.db.patch(first.jobId, { status: "quarantined", errorCode: "hold:unauthorized" }));
    const held = await t.run(async (ctx) => ctx.storage.store(pdf("fund-b")));
    expect(await a.as.mutation(api.jobs.register, { storageId: held, filename: "same.pdf" })).toEqual({ jobId: first.jobId, deduped: true, rescannable: true });
    expect((await t.run(async (ctx) => ctx.db.get(bRows.jobId)))?.dedupeHits).toBeUndefined();
    await expect(a.as.mutation(api.jobs.register, { storageId: same, filename: "twice.pdf" })).rejects.toThrow(/File not found/);
  });

  it("runs pipeline stages only on jobs of the tenant they carry", async () => {
    const { t, tenantA, tenantB, bRows } = await twoTenants();
    const wrong = { tenantId: tenantA, jobId: bRows.jobId };
    expect(await t.query(internal.stages.getJob, wrong)).toBeNull();
    expect(await t.query(internal.stages.getPages, wrong)).toEqual([]);
    await expect(t.mutation(internal.stages.advance, { ...wrong, event: "PARSED" })).rejects.toThrow(/Job not found/);
    await expect(t.mutation(internal.progress.startStep, { ...wrong, step: "parse" })).rejects.toThrow(/Job not found/);
    await expect(t.mutation(internal.stages.savePages, { ...wrong, pages: [{ page: 1, text: "overwrite" }] })).rejects.toThrow();
    await expect(t.mutation(internal.stages.splitPacket, { ...wrong, ranges: [{ start: 1, end: 1 }] })).rejects.toThrow(/Job not found/);
    expect(await t.query(internal.stages.getPages, { tenantId: tenantB, jobId: bRows.jobId })).toEqual([{ page: 1, text: "fund-b secret page" }]);
    expect((await t.query(internal.modelConfig.get, { tenantId: tenantA })).models.extract).not.toBe(B_MODEL);
    expect((await t.query(internal.modelConfig.get, { tenantId: tenantB })).models.extract).toBe(B_MODEL);
  });

  it("refuses an insert or a patch that crosses the tenant line", async () => {
    const { t, tenantA, tenantB, bRows } = await twoTenants();
    await expect(t.mutation(internal.modelConfig.save, { tenantId: tenantA, step: "extract", model: "vendor/a", contextTokens: 1, by: null, byName: "test" })).resolves.toEqual({ changed: true });
    expect((await t.query(internal.modelConfig.get, { tenantId: tenantB })).models.extract).toBe(B_MODEL);
    const store = { tenantId: tenantA, jobId: bRows.jobId, docType: "lpa", classification: {}, fields: {}, issues: [], status: "complete" as const, validationRetries: 0 };
    await expect(t.mutation(internal.stages.store, store)).rejects.toThrow(/not found/);
  });

  it("writes service rows to the default tenant only", async () => {
    const { a, b } = await twoTenants();
    await a.as.mutation(api.golden.importDrafts, { token: TOKEN, files: [{ sample: "svc", docType: "lpa", labels: [{ path: "carry_pct", status: "found", value: 20 }] }] });
    expect(await a.as.query(api.golden.list, { sample: "svc" })).toEqual([]);
    expect(await b.as.query(api.golden.list, { sample: "svc" })).toEqual([]);
  });

  it("denies a member who has no tenant", async () => {
    const { t, a } = await twoTenants();
    await t.run(async (ctx) => ctx.db.patch(a.userId, { tenantId: undefined }));
    await expect(a.as.query(api.jobs.list, {})).rejects.toThrow(/no fund/);
    await expect(a.as.mutation(api.jobs.generateUploadUrl, {})).rejects.toThrow(/no fund/);
    expect(await a.as.query(api.users.me, {})).toMatchObject({ role: "member", hasTenant: false });
  });
});
