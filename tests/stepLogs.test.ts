import { registerCore, sessionIdentity } from "@convex-dev/auth/test";
import { registerPassword } from "@convex-dev/auth/components/password/test";
import { registerUsername } from "@convex-dev/auth/components/username/test";
import { convexTest } from "convex-test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api, internal } from "../convex/_generated/api";
import type { Id } from "../convex/_generated/dataModel";
import schema from "../convex/schema";
import { CONFIG } from "../src/config";

const modules = import.meta.glob("../convex/**/*.*s");
const PASSWORD = "correct horse battery staple";

function setup() {
  const t = convexTest(schema, modules);
  registerCore(t);
  registerPassword(t);
  registerUsername(t);
  return t;
}

type T = ReturnType<typeof setup>;

async function user(t: T, username: string, tenantId: Id<"tenants">, role: "admin" | "member") {
  const result = await t.mutation(api.auth.signUpWithUsernamePassword, { username, password: PASSWORD });
  if (result.status !== "complete") throw new Error("Sign-up failed.");
  await t.run(async (ctx) => {
    const last = (await ctx.db.query("users").collect()).at(-1);
    if (!last) throw new Error("No user row.");
    await ctx.db.patch(last._id, { tenantId, role, testUser: false });
  });
  return t.withIdentity(sessionIdentity(result.tokens));
}

async function seedJob(t: T, tenantId: Id<"tenants">, rows: number) {
  return t.run(async (ctx) => {
    const storageId = await ctx.storage.store(new Blob(["%PDF-1.4"], { type: "application/pdf" }));
    const jobId = await ctx.db.insert("jobs", { tenantId, storageId, filename: "w9.pdf", sha256: `sha-${tenantId}`, status: "failed", workflowId: "wf" });
    await ctx.db.insert("stepRuns", {
      tenantId,
      jobId,
      workflowId: "wf",
      step: "extract",
      state: "failed",
      attempts: 3,
      startedAt: 20,
      finishedAt: 30,
      durationMs: 10,
      guards: [{ name: "schema", passed: false }],
      idempotentHits: 0,
      model: "vendor/served",
      errorCode: "llm_timeout",
      error: "Timed out.",
      checkpoint: { secret: "do not return" },
      usage: { promptTokens: 10, completionTokens: 5, cachedTokens: 0, costUsd: 0.01 },
    });
    await ctx.db.insert("stepRuns", { tenantId, jobId, workflowId: "wf", step: "parse", state: "succeeded", attempts: 1, startedAt: 10, guards: [], idempotentHits: 0 });
    for (let i = 0; i < rows; i += 1) {
      await ctx.db.insert("stepRuns", { tenantId, jobId, workflowId: `old-${i}`, step: "scan", state: "succeeded", attempts: 1, startedAt: 1, guards: [], idempotentHits: 0 });
    }
    return jobId;
  });
}

describe("stepLogs.forJob", () => {
  beforeEach(() => {
    vi.stubEnv("ENVIRONMENT", "e2e");
    vi.stubEnv("CONVEX_CLOUD_URL", "http://127.0.0.1:3210");
  });
  afterEach(() => vi.unstubAllEnvs());

  it("returns the step logs of a job to an admin, oldest first, without the checkpoint", async () => {
    const t = setup();
    const tenant = await t.mutation(internal.tenants.create, { slug: "fund-a", name: "Fund A" });
    const admin = await user(t, "ada", tenant, "admin");
    const jobId = await seedJob(t, tenant, 0);
    const view = await admin.query(api.stepLogs.forJob, { jobId });
    expect(view?.filename).toBe("w9.pdf");
    expect(view?.steps.map((s) => s.step)).toEqual(["parse", "extract"]);
    expect(view?.steps[1]).toMatchObject({ errorCode: "llm_timeout", attempts: 3, model: "vendor/served", costUsd: 0.01, tokens: 15 });
    expect(JSON.stringify(view)).not.toContain("do not return");
  });

  it("denies a member", async () => {
    const t = setup();
    const tenant = await t.mutation(internal.tenants.create, { slug: "fund-a", name: "Fund A" });
    const member = await user(t, "mia", tenant, "member");
    const jobId = await seedJob(t, tenant, 0);
    await expect(member.query(api.stepLogs.forJob, { jobId })).rejects.toThrow();
  });

  it("does not show the job of another tenant to an admin", async () => {
    const t = setup();
    const [a, b] = await Promise.all([
      t.mutation(internal.tenants.create, { slug: "fund-a", name: "Fund A" }),
      t.mutation(internal.tenants.create, { slug: "fund-b", name: "Fund B" }),
    ]);
    const adminA = await user(t, "ada", a, "admin");
    const jobB = await seedJob(t, b, 0);
    expect(await adminA.query(api.stepLogs.forJob, { jobId: jobB })).toBeNull();
  });

  it("stops at the row limit and says so", async () => {
    const t = setup();
    const tenant = await t.mutation(internal.tenants.create, { slug: "fund-a", name: "Fund A" });
    const admin = await user(t, "ada", tenant, "admin");
    const jobId = await seedJob(t, tenant, CONFIG.limits.maxStepRows + 5);
    const view = await admin.query(api.stepLogs.forJob, { jobId });
    expect(view?.steps).toHaveLength(CONFIG.limits.maxStepRows);
    expect(view?.limitReached).toBe(true);
  });
});
