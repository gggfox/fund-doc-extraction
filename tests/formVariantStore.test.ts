import workflow from "@convex-dev/workflow/test";
import { convexTest } from "convex-test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { internal } from "../convex/_generated/api";
import type { Id } from "../convex/_generated/dataModel";
import schema from "../convex/schema";
import { buildVariantConfusion } from "../src/lib/evalVariant";
import { buildOverview, type OverviewRun } from "../src/lib/evalOverview";
import { ALL_VARIANTS } from "../src/lib/lpaVariant";
import { footersOfPages, layoutPage, storedPages } from "../src/lib/pageLayout";
import { inReviewQueue, variantIssue } from "../src/lib/reviewQueue";
import { recordedClient } from "../src/lib/evalRun";
import { loadGoldenCases } from "../src/lib/goldenLoad";
import { memoryOps } from "../src/lib/stages/memory";
import { documentRun, runStages } from "../src/lib/stages/run";

const modules = import.meta.glob("../convex/**/*.*s");

function setup() {
  const t = convexTest(schema, modules);
  workflow.register(t);
  return t;
}

type T = ReturnType<typeof setup>;

async function seedJob(t: T): Promise<{ tenantId: Id<"tenants">; jobId: Id<"jobs"> }> {
  const tenantId = await t.mutation(internal.tenants.create, { slug: "fund-a", name: "Fund A" });
  const jobId = await t.run(async (ctx) => {
    const storageId = await ctx.storage.store(new Blob(["%PDF-1.4 lpa"], { type: "application/pdf" }));
    return ctx.db.insert("jobs", { tenantId, storageId, filename: "lpa.pdf", sha256: `sha-${Math.random()}`, status: "extracting", workflowId: "wf" });
  });
  return { tenantId, jobId };
}

const storeArgs = { docType: "lpa", classification: { doc_type: "lpa", confidence: 0.9 }, fields: {}, issues: [], status: "needs_review" as const, validationRetries: 0 };

describe("formVariant in Convex", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubEnv("ENVIRONMENT", "e2e");
    vi.stubEnv("CONVEX_CLOUD_URL", "http://127.0.0.1:3210");
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.useRealTimers();
  });

  it.each(ALL_VARIANTS)("stores %s on the job and on the run", async (variant) => {
    const t = setup();
    const { tenantId, jobId } = await seedJob(t);
    const { runId } = await t.mutation(internal.stages.store, { tenantId, jobId, ...storeArgs, formVariant: variant });
    const [job, run] = await t.run(async (ctx) => Promise.all([ctx.db.get(jobId), ctx.db.get(runId)]));
    expect(job?.formVariant).toBe(variant);
    expect(run?.formVariant).toBe(variant);
  });

  it("stores no variant when the pipeline gives none", async () => {
    const t = setup();
    const { tenantId, jobId } = await seedJob(t);
    const { runId } = await t.mutation(internal.stages.store, { tenantId, jobId, ...storeArgs });
    const [job, run] = await t.run(async (ctx) => Promise.all([ctx.db.get(jobId), ctx.db.get(runId)]));
    expect(job?.formVariant).toBeUndefined();
    expect(run?.formVariant).toBeUndefined();
  });

  it("stores the page footers and gives them back as layout pages", async () => {
    const t = setup();
    const { tenantId, jobId } = await seedJob(t);
    await t.mutation(internal.stages.savePages, { tenantId, jobId, pages: [{ page: 1, text: "a", footers: ["Form LPA-A Page 1"] }, { page: 2, text: "b" }] });
    const pages = await t.query(internal.stages.getLayoutPages, { tenantId, jobId });
    expect(pages[0]?.footers).toEqual(["Form LPA-A Page 1"]);
    expect(footersOfPages(pages)).toEqual([{ page: 1, text: "Form LPA-A Page 1" }]);
  });

  it("stores the variant confusion of an eval run and shows it in the overview", async () => {
    const t = setup();
    const tenantId = await t.mutation(internal.tenants.create, { slug: "default", name: "Default" });
    const variantConfusion = buildVariantConfusion([{ expected: "form_a", predicted: "form_a" }, { expected: "form_b", predicted: "unknown" }]);
    const total = { labels: 0, expected: 0, predicted: 0, correct: 0, abstainOk: 0, pageChecked: 0, pageCorrect: 0, precision: null, recall: null, accuracy: null, pageAccuracy: null };
    const row = await t.run(async (ctx) => {
      const id = await ctx.db.insert("evalRuns", {
        tenantId,
        startedAt: 1,
        gitSha: "abc",
        layer: "ci",
        mode: "recorded",
        promptVersion: "p",
        schemaVersions: {},
        perField: [],
        total,
        cases: [],
        costUsd: 0,
        avgLatencyMs: 0,
        maxLatencyMs: 0,
        gate: { passed: true, problems: [] },
        diffs: [],
        variantConfusion,
      });
      return ctx.db.get(id);
    });
    if (!row) throw new Error("No eval run.");
    const latest: OverviewRun = row;
    expect(buildOverview(latest, [latest], 5).variants).toEqual({ cells: variantConfusion, accuracy: 0.5 });
    expect(buildOverview({ ...latest, variantConfusion: undefined }, [], 5).variants).toBeNull();
  });
});

describe("footers in stored pages", () => {
  it("keeps the footers of each page", () => {
    const doc = {
      pages: [{ page: 1, text: "a" }, { page: 2, text: "b" }],
      tables: [],
      blocks: [],
      footers: [{ page: 1, text: "Form LPA-B" }, { page: 1, text: "Page 1" }],
    };
    const stored = storedPages(doc);
    expect(stored.map((p) => p.footers)).toEqual([["Form LPA-B", "Page 1"], []]);
    expect(stored.map(layoutPage).map((p) => p.footers)).toEqual([["Form LPA-B", "Page 1"], []]);
    expect(footersOfPages(stored)).toEqual(doc.footers);
  });

  it("stores no footers when the parser gives none", () => {
    expect(storedPages({ pages: [{ page: 1, text: "a" }], tables: [], blocks: [] })[0]?.footers).toBeUndefined();
    expect(footersOfPages([{ page: 1 }])).toBeUndefined();
  });
});

describe("formVariant in the pipeline store step", () => {
  it("passes the detected variant to the store step", async () => {
    const c = loadGoldenCases("fixtures/eval").find((x) => x.name === "lpa-variant-unknown");
    if (!c) throw new Error("Golden case lpa-variant-unknown is missing.");
    const ops = memoryOps(c.pages, recordedClient(c), [], c.footers ? { footers: c.footers } : {});
    documentRun(await runStages(ops, c.name));
    expect(ops.state.runs.at(-1)?.formVariant).toBe("unknown");
  });
});

describe("unknown form variant in the review queue", () => {
  const unknown = { path: "form_variant", code: "unknown_form_variant", message: "The page footers do not match a known LPA form variant." };

  it("shows an LPA with an unknown variant and no field issue, with the reason", () => {
    const job = { status: "needs_review", fields: { carry_pct: { value: 20, status: "found", confidence: 0.9 } }, issues: [unknown] };
    expect(inReviewQueue(job)).toBe(true);
    expect(variantIssue(job.issues)?.message).toBe(unknown.message);
  });

  it("keeps a document without field or variant issues out of the queue", () => {
    expect(inReviewQueue({ status: "needs_review", fields: {}, issues: [] })).toBe(false);
    expect(inReviewQueue({ status: "complete", fields: {}, issues: [unknown] })).toBe(false);
  });
});
