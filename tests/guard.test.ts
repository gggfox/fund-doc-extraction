import { registerCore, sessionIdentity } from "@convex-dev/auth/test";
import { registerPassword } from "@convex-dev/auth/components/password/test";
import { registerUsername } from "@convex-dev/auth/components/username/test";
import { convexTest } from "convex-test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "../convex/_generated/api";
import type { Id } from "../convex/_generated/dataModel";
import { query } from "../convex/_generated/server";
import { guardKind } from "../convex/lib/guard";
import schema from "../convex/schema";

const modules = import.meta.glob("../convex/**/*.*s");
const PASSWORD = "correct horse battery staple";
const TOKEN = "service-token-for-tests";

type Registered = { isPublic?: unknown; isQuery?: unknown; isMutation?: unknown; isAction?: unknown };

function isPublicFunction(value: unknown): value is Registered {
  if (typeof value !== "function" && (typeof value !== "object" || value === null)) return false;
  const fn: Registered = value;
  return fn.isPublic === true && (fn.isQuery === true || fn.isMutation === true || fn.isAction === true);
}

function unguarded(moduleExports: Record<string, Record<string, unknown>>): string[] {
  const missing: string[] = [];
  for (const [path, exports] of Object.entries(moduleExports)) {
    for (const [name, value] of Object.entries(exports)) {
      if (isPublicFunction(value) && guardKind(value) === undefined) missing.push(`${path}:${name}`);
    }
  }
  return missing;
}

async function loadAppModules(): Promise<Record<string, Record<string, unknown>>> {
  const out: Record<string, Record<string, unknown>> = {};
  for (const [path, load] of Object.entries(modules)) {
    if (path.includes("/_generated/") || path.endsWith(".config.ts")) continue;
    const loaded: unknown = await load();
    if (typeof loaded === "object" && loaded !== null) out[path] = Object.fromEntries(Object.entries(loaded));
  }
  return out;
}

describe("guard coverage", () => {
  it("every public Convex function uses a guard builder", async () => {
    const all = await loadAppModules();
    expect(Object.keys(all).length).toBeGreaterThan(10);
    expect(unguarded(all)).toEqual([]);
  });

  it("finds a public function that skips the guard", () => {
    const raw = query({ args: {}, handler: async () => null });
    expect(unguarded({ "convex/bad.ts": { raw } })).toEqual(["convex/bad.ts:raw"]);
  });

  it("tags each function with the expected guard", async () => {
    const all = await loadAppModules();
    const kind = (path: string, name: string) => guardKind(all[`../convex/${path}`]?.[name]);
    expect(kind("jobs.ts", "list")).toBe("member");
    expect(kind("jobs.ts", "register")).toBe("member");
    expect(kind("users.ts", "me")).toBe("signedIn");
    expect(kind("users.ts", "setRole")).toBe("admin");
    expect(kind("users.ts", "list")).toBe("admin");
    expect(kind("modelConfig.ts", "change")).toBe("admin");
    expect(kind("modelConfig.ts", "current")).toBe("member");
    expect(kind("modelConfig.ts", "history")).toBe("member");
    expect(kind("evals.ts", "record")).toBe("service");
    expect(kind("golden.ts", "verifiedPage")).toBe("service");
    expect(kind("auth.ts", "signOut")).toBe("open");
  });
});

function setup() {
  const t = convexTest(schema, modules);
  registerCore(t);
  registerPassword(t);
  registerUsername(t);
  return t;
}

type T = ReturnType<typeof setup>;

function openTestSignIn() {
  vi.stubEnv("ENVIRONMENT", "e2e");
  vi.stubEnv("CONVEX_CLOUD_URL", "http://127.0.0.1:3210");
}

async function signUp(t: T, username: string) {
  const result = await t.mutation(api.auth.signUpWithUsernamePassword, { username, password: PASSWORD });
  if (result.status !== "complete") throw new Error(`Sign-up failed: ${JSON.stringify(result)}`);
  const userId: Id<"users"> = await t.run(async (ctx) => {
    const rows = await ctx.db.query("users").collect();
    const last = rows.at(-1);
    if (!last) throw new Error("No user row.");
    return last._id;
  });
  return { userId, as: t.withIdentity(sessionIdentity(result.tokens)) };
}

async function userWithRole(t: T, username: string, role: "admin" | "member" | undefined) {
  const user = await signUp(t, username);
  await t.run(async (ctx) => ctx.db.patch(user.userId, { role, testUser: false }));
  return user;
}

describe("guard rules", () => {
  beforeEach(() => {
    openTestSignIn();
    vi.stubEnv("EVAL_INGEST_TOKEN", TOKEN);
  });
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("denies a caller without an identity", async () => {
    const t = setup();
    await expect(t.query(api.jobs.list, {})).rejects.toThrow(/Sign in first/);
    await expect(t.query(api.users.me, {})).rejects.toThrow(/Sign in first/);
    await expect(t.mutation(api.jobs.generateUploadUrl, {})).rejects.toThrow(/Sign in first/);
  });

  it("denies an identity with no live session", async () => {
    const t = setup();
    await expect(t.withIdentity({ subject: "made-up-session" }).query(api.jobs.list, {})).rejects.toThrow(/Sign in first/);
  });

  it("lets a user without a role read only their own account", async () => {
    const t = setup();
    const { as } = await userWithRole(t, "pending", undefined);
    expect(await as.query(api.users.me, {})).toMatchObject({ role: null });
    await expect(as.query(api.jobs.list, {})).rejects.toThrow(/no role/);
    await expect(as.query(api.modelConfig.current, {})).rejects.toThrow(/no role/);
  });

  it("lets a member use the app but not the admin functions", async () => {
    const t = setup();
    const { as } = await userWithRole(t, "member", "member");
    const other = await userWithRole(t, "other", undefined);
    expect(await as.query(api.jobs.list, {})).toEqual([]);
    await expect(as.query(api.users.list, {})).rejects.toThrow(/Only an admin/);
    await expect(as.mutation(api.users.setRole, { userId: other.userId, role: "admin" })).rejects.toThrow(/Only an admin/);
  });

  it("lets an admin grant a role, but not change their own role", async () => {
    const t = setup();
    const admin = await userWithRole(t, "admin", "admin");
    const other = await userWithRole(t, "other", undefined);
    await admin.as.mutation(api.users.setRole, { userId: other.userId, role: "member" });
    expect(await other.as.query(api.jobs.list, {})).toEqual([]);
    expect((await admin.as.query(api.users.list, {})).map((u) => u.role)).toEqual(["admin", "member"]);
    await expect(admin.as.mutation(api.users.setRole, { userId: admin.userId, role: null })).rejects.toThrow(/own role/);
  });

  it("denies a test account when test sign-in is closed", async () => {
    const t = setup();
    const { as } = await signUp(t, "e2e-user");
    expect(await as.query(api.users.me, {})).toMatchObject({ role: "admin" });
    vi.stubEnv("CONVEX_CLOUD_URL", "https://happy-animal-123.convex.cloud");
    await expect(as.query(api.jobs.list, {})).rejects.toThrow(/local e2e deployment/);
    await expect(as.query(api.users.me, {})).rejects.toThrow(/local e2e deployment/);
  });

  it.each([
    ["a cloud deployment", "e2e", "https://happy-animal-123.convex.cloud"],
    ["a production environment", "production", "http://127.0.0.1:3210"],
  ])("refuses test sign-up on %s", async (_name, environment, cloudUrl) => {
    vi.stubEnv("ENVIRONMENT", environment);
    vi.stubEnv("CONVEX_CLOUD_URL", cloudUrl);
    const t = setup();
    await expect(signUp(t, "intruder")).rejects.toThrow(/local e2e deployment/);
    expect(await t.run(async (ctx) => ctx.db.query("users").collect())).toEqual([]);
  });

  it("refuses test sign-in after the deployment leaves e2e mode", async () => {
    const t = setup();
    await signUp(t, "e2e-user");
    vi.stubEnv("ENVIRONMENT", "production");
    await expect(t.mutation(api.auth.signInWithUsernamePassword, { username: "e2e-user", password: PASSWORD })).rejects.toThrow(
      /local e2e deployment/,
    );
  });

  it("checks the service token for script functions", async () => {
    const t = setup();
    await expect(t.query(api.golden.verifiedPage, { token: "wrong-token-value", cursor: null })).rejects.toThrow(/Invalid/);
    await t.mutation(api.golden.importDrafts, { token: TOKEN, files: [] });
    expect((await t.query(api.golden.verifiedPage, { token: TOKEN, cursor: null })).page).toEqual([]);
  });

  it("refuses the service functions when no token is set", async () => {
    vi.stubEnv("EVAL_INGEST_TOKEN", "");
    const t = setup();
    await expect(t.query(api.golden.verifiedForSample, { token: TOKEN, sample: "x" })).rejects.toThrow(/not set/);
  });
});
