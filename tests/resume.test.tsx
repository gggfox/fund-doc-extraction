import workflow from "@convex-dev/workflow/test";
import { convexTest } from "convex-test";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { internal } from "../convex/_generated/api";
import type { Id } from "../convex/_generated/dataModel";
import schema from "../convex/schema";
import { CLASSIFY_PROMPT_VERSION } from "../src/lib/schemas/classify";
import { canRescan, errorCodeOf, scanFaultOf, statusKey } from "../src/lib/scanFault";
import { findResumable, resumeClassify, resumeExtract, resumeParse } from "../src/lib/stages/resume";
import { Badge } from "../src/ui/Badge";
import { COPY } from "../src/ui/copy";

const modules = import.meta.glob("../convex/**/*.*s");

const usage = { promptTokens: 1, completionTokens: 1, cachedTokens: 0, costUsd: 0.01 };

describe("scan fault", () => {
  it("reads the hold code from the workflow error", () => {
    expect(errorCodeOf("Malware scan on hold: hold:unauthorized.")).toBe("hold:unauthorized");
    expect(errorCodeOf("boom")).toBeUndefined();
  });

  it("separates an auth error from an outage and from a real quarantine", () => {
    expect(scanFaultOf("hold:unauthorized")).toBe("unauthorized");
    expect(scanFaultOf("hold:network_error")).toBe("unavailable");
    expect(scanFaultOf(undefined)).toBeNull();
    expect(statusKey("quarantined", "hold:unauthorized")).toBe("scan_unauthorized");
    expect(statusKey("quarantined", undefined)).toBe("quarantined");
  });

  it("offers a re-scan for held and quarantined jobs only", () => {
    expect(["scan_hold", "quarantined"].every(canRescan)).toBe(true);
    expect(["uploaded", "failed", "approved", "scanning"].some(canRescan)).toBe(false);
  });

  it("shows Scanner auth failed, not Quarantined, for hold:unauthorized", () => {
    const html = renderToStaticMarkup(<Badge value="quarantined" errorCode="hold:unauthorized" />);
    expect(html).toContain(COPY.status.scan_unauthorized);
    expect(html).not.toContain("Quarantined");
    expect(renderToStaticMarkup(<Badge value="quarantined" />)).toContain("Quarantined");
    expect(COPY.upload.scanNote.quarantined).not.toContain("blocked");
  });
});

describe("findResumable", () => {
  const row = (over: Partial<Parameters<typeof findResumable>[0][number]>) => ({ step: "classify", state: "succeeded", startedAt: 1, checkpoint: {}, model: "m", promptVersion: "p", ...over });
  const want = { step: "classify", model: "m", promptVersion: "p" } as const;

  it("picks the newest good row for the same model and prompt version", () => {
    const rows = [row({ startedAt: 1 }), row({ startedAt: 5 }), row({ startedAt: 9, state: "failed" })];
    expect(findResumable(rows, want)?.startedAt).toBe(5);
  });

  it("skips rows for another model, another prompt version or without a checkpoint", () => {
    const rows = [row({ model: "other" }), row({ promptVersion: "old" }), row({ checkpoint: undefined }), row({ step: "extract" })];
    expect(findResumable(rows, want)).toBeNull();
  });
});

describe("checkpoint parsers", () => {
  it("accepts good outputs and rejects bad ones", () => {
    expect(resumeParse({ pageCount: 2, split: { kind: "single" }, footers: [{ page: 1, text: "x" }] })?.pageCount).toBe(2);
    expect(resumeParse({ pageCount: "2" })).toBeNull();
    const cls = { ok: true, classification: { doc_type: "w9", confidence: 0.9 }, usage, guards: [], model: "m" };
    expect(resumeClassify(cls)?.ok).toBe(true);
    expect(resumeClassify({ ...cls, ok: false })).toBeNull();
    expect(resumeExtract({ ok: true, doc: { a: 1 }, usage, validationRetries: 0, guards: [], model: "m" })?.ok).toBe(true);
    expect(resumeExtract(null)).toBeNull();
  });
});

function setup() {
  const t = convexTest(schema, modules);
  workflow.register(t);
  return t;
}
type T = ReturnType<typeof setup>;

async function seed(t: T, workflowId: string) {
  const tenantId = await t.mutation(internal.tenants.create, { slug: "fund-a", name: "Fund A" });
  const jobId = await t.run(async (ctx) => {
    const storageId = await ctx.storage.store(new Blob(["%PDF-1.4 x"], { type: "application/pdf" }));
    return ctx.db.insert("jobs", { tenantId, storageId, filename: "a.pdf", sha256: "sha", status: "verifying", workflowId });
  });
  return { tenantId, jobId };
}

type Scope = { tenantId: Id<"tenants">; jobId: Id<"jobs"> };

async function addRow(t: T, { tenantId, jobId }: Scope, workflowId: string, over: object) {
  await t.run((ctx) =>
    ctx.db.insert("stepRuns", { tenantId, jobId, workflowId, step: "parse", state: "succeeded", attempts: 1, startedAt: 1, guards: [], idempotentHits: 0, ...over }),
  );
}

describe("resume in Convex", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubEnv("ENVIRONMENT", "e2e");
    vi.stubEnv("CONVEX_CLOUD_URL", "http://127.0.0.1:3210");
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.useRealTimers();
  });

  it("reuses the parse checkpoint of an earlier run and keeps the earlier step rows", async () => {
    const t = setup();
    const { tenantId, jobId } = await seed(t, "wf2");
    const checkpoint = { pageCount: 3, split: { kind: "single" } };
    await addRow(t, { tenantId, jobId }, "wf1", { checkpoint });
    await addRow(t, { tenantId, jobId }, "wf1", { step: "verify", state: "failed", errorCode: "boom" });
    expect(await t.mutation(internal.progress.resumeStep, { tenantId, jobId, step: "parse" })).toEqual(checkpoint);
    const rows = await t.run((ctx) => ctx.db.query("stepRuns").collect());
    expect(rows.filter((r) => r.workflowId === "wf1")).toHaveLength(2);
    expect(rows.find((r) => r.workflowId === "wf2")).toMatchObject({ step: "parse", state: "succeeded", resumed: true });
  });

  it("does not reuse a classify checkpoint made with another prompt version", async () => {
    const t = setup();
    const { tenantId, jobId } = await seed(t, "wf2");
    await addRow(t, { tenantId, jobId }, "wf1", { step: "classify", checkpoint: { ok: true }, model: "old/model", promptVersion: CLASSIFY_PROMPT_VERSION });
    expect(await t.mutation(internal.progress.resumeStep, { tenantId, jobId, step: "classify" })).toBeNull();
  });

  it("marks a scanner hold as a scanner fault on the job", async () => {
    const t = setup();
    const { tenantId, jobId } = await seed(t, "wf2");
    await t.run((ctx) => ctx.db.patch(jobId, { status: "scan_hold" }));
    await t.mutation(internal.stages.markFailed, { tenantId, jobId, error: "Malware scan on hold: hold:unauthorized." });
    const job = await t.run((ctx) => ctx.db.get(jobId));
    expect(job).toMatchObject({ status: "quarantined", errorCode: "hold:unauthorized" });
  });
});
