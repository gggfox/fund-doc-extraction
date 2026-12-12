import { registerCore, sessionIdentity } from "@convex-dev/auth/test";
import { registerPassword } from "@convex-dev/auth/components/password/test";
import { registerUsername } from "@convex-dev/auth/components/username/test";
import workflow from "@convex-dev/workflow/test";
import { convexTest } from "convex-test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api, internal } from "../convex/_generated/api";
import schema from "../convex/schema";

const modules = import.meta.glob("../convex/**/*.*s");

async function seed() {
  const t = convexTest(schema, modules);
  registerCore(t);
  registerPassword(t);
  registerUsername(t);
  workflow.register(t);
  const tenantId = await t.mutation(internal.tenants.create, { slug: "fund-a", name: "Fund A" });
  const result = await t.mutation(api.auth.signUpWithUsernamePassword, { username: "alice", password: "correct horse battery staple" });
  if (result.status !== "complete") throw new Error("Sign-up failed.");
  const jobId = await t.run(async (ctx) => {
    const last = (await ctx.db.query("users").collect()).at(-1);
    if (!last) throw new Error("No user row.");
    await ctx.db.patch(last._id, { tenantId, role: "member", testUser: false });
    const storageId = await ctx.storage.store(new Blob(["%PDF-1.4 a"], { type: "application/pdf" }));
    const fields = { carry_pct: { value: 20, status: "found", evidence: { quote: "20%", page: 1 }, confidence: 0.9 } };
    return ctx.db.insert("jobs", { tenantId, storageId, filename: "a.pdf", sha256: "sha-a", status: "needs_review", docType: "lpa", fields, issues: [{ path: "other", code: "low_confidence", message: "Check this field." }], workflowId: "wf" });
  });
  return { t, jobId, as: t.withIdentity(sessionIdentity(result.tokens)) };
}

describe("review.correct", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubEnv("ENVIRONMENT", "e2e");
    vi.stubEnv("CONVEX_CLOUD_URL", "http://127.0.0.1:3210");
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.useRealTimers();
  });

  it("keeps one eval case for each corrected field, with the latest value", async () => {
    const { t, jobId, as } = await seed();
    await as.mutation(api.review.correct, { jobId, path: "carry_pct", value: 15 });
    await as.mutation(api.review.correct, { jobId, path: "carry_pct", value: 18 });
    const cases = await t.run((ctx) => ctx.db.query("evalCases").collect());
    expect(cases).toHaveLength(1);
    expect(cases[0]).toMatchObject({ path: "carry_pct", expected: 18, original: 20 });
  });
});
