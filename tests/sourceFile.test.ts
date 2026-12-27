import { registerCore, sessionIdentity } from "@convex-dev/auth/test";
import { registerPassword } from "@convex-dev/auth/components/password/test";
import { registerUsername } from "@convex-dev/auth/components/username/test";
import { convexTest } from "convex-test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api, internal } from "../convex/_generated/api";
import type { Doc, Id } from "../convex/_generated/dataModel";
import schema from "../convex/schema";
import { sourceFileUrl, sourceViewable } from "../src/lib/sourceFile";

const modules = import.meta.glob("../convex/**/*.*s");
const PASSWORD = "correct horse battery staple";
const SITE = "https://app.example.test";
const BODY = "%PDF-1.4 fund-b secret";

function setup() {
  const t = convexTest(schema, modules);
  registerCore(t);
  registerPassword(t);
  registerUsername(t);
  return t;
}

type T = ReturnType<typeof setup>;

async function user(t: T, username: string, patch: Partial<Doc<"users">>) {
  const result = await t.mutation(api.auth.signUpWithUsernamePassword, { username, password: PASSWORD });
  if (result.status !== "complete") throw new Error("Sign-up failed.");
  await t.run(async (ctx) => {
    const last = (await ctx.db.query("users").collect()).at(-1);
    if (!last) throw new Error("No user row.");
    await ctx.db.patch(last._id, { testUser: false, role: undefined, tenantId: undefined, ...patch });
  });
  return t.withIdentity(sessionIdentity(result.tokens));
}

async function seedJob(t: T, tenantId: Id<"tenants">, patch: Partial<Doc<"jobs">> = {}) {
  return t.run(async (ctx) => {
    const storageId = await ctx.storage.store(new Blob([BODY], { type: "application/pdf" }));
    return ctx.db.insert("jobs", { tenantId, storageId, filename: "b.pdf", sha256: "b", status: "needs_review", pageCount: 1, ...patch });
  });
}

const path = (jobId: string) => {
  const url = new URL(sourceFileUrl("https://x.test", jobId));
  return `${url.pathname}${url.search}`;
};

describe("source file route", () => {
  beforeEach(() => {
    vi.stubEnv("ENVIRONMENT", "e2e");
    vi.stubEnv("CONVEX_CLOUD_URL", "http://127.0.0.1:3210");
    vi.stubEnv("CONVEX_SITE_URL", "http://127.0.0.1:3211");
    vi.stubEnv("SITE_URL", SITE);
  });
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  async function world() {
    const t = setup();
    const tenantA = await t.mutation(internal.tenants.create, { slug: "fund-a", name: "Fund A" });
    const tenantB = await t.mutation(internal.tenants.create, { slug: "fund-b", name: "Fund B" });
    const other = await user(t, "alice", { tenantId: tenantA, role: "member" });
    const owner = await user(t, "bob", { tenantId: tenantB, role: "member" });
    return { t, tenantB, other, owner, jobId: await seedJob(t, tenantB) };
  }

  it("gives the file to a member of the tenant and forbids a cache", async () => {
    const { owner, jobId } = await world();
    const response = await owner.fetch(path(jobId));
    expect(response.status).toBe(200);
    expect(await response.text()).toBe(BODY);
    expect(response.headers.get("Cache-Control")).toBe("private, no-store");
    expect(response.headers.get("Access-Control-Allow-Origin")).toBe(SITE);
    expect(await owner.query(api.sourceFile.locate, { jobId })).toMatchObject({ url: sourceFileUrl("http://127.0.0.1:3211", jobId) });
  });

  it("refuses a caller who is not signed in", async () => {
    const { t, jobId } = await world();
    const response = await t.fetch(path(jobId));
    expect(response.status).toBe(401);
    expect(await response.text()).not.toContain("secret");
    await expect(t.query(api.sourceFile.locate, { jobId })).rejects.toThrow(/Sign in first/);
    expect((await t.withIdentity({ subject: "made-up-session" }).fetch(path(jobId))).status).toBe(401);
  });

  it("refuses a member of another tenant and does not say that the job exists", async () => {
    const { other, jobId } = await world();
    const foreign = await other.fetch(path(jobId));
    const absent = await other.fetch(path("no-such-job"));
    expect([foreign.status, absent.status]).toEqual([404, 404]);
    expect(await foreign.text()).toBe(await absent.text());
    expect(await other.query(api.sourceFile.locate, { jobId })).toBeNull();
  });

  it("refuses a user without a role", async () => {
    const { t, tenantB, jobId } = await world();
    const pending = await user(t, "carol", { tenantId: tenantB });
    expect((await pending.fetch(path(jobId))).status).toBe(403);
  });

  it.each(["uploaded", "scanning", "scan_hold", "quarantined"] as const)("does not give a file with the status %s", async (status) => {
    const { t, tenantB, owner } = await world();
    const jobId = await seedJob(t, tenantB, { status });
    expect((await owner.fetch(path(jobId))).status).toBe(404);
  });

  it("answers the preflight for the app origin only", async () => {
    const { t, jobId } = await world();
    const response = await t.fetch(path(jobId), { method: "OPTIONS" });
    expect(response.status).toBe(204);
    expect(response.headers.get("Access-Control-Allow-Origin")).toBe(SITE);
    expect(response.headers.get("Access-Control-Allow-Headers")).toBe("Authorization");
  });
});

describe("sourceViewable", () => {
  it("needs a finished scan and parse", () => {
    expect(sourceViewable({ status: "approved", pageCount: 2 })).toBe(true);
    expect(sourceViewable({ status: "failed" })).toBe(false);
    expect(sourceViewable({ status: "quarantined", pageCount: 2 })).toBe(false);
  });
});
