import { registerCore, sessionIdentity } from "@convex-dev/auth/test";
import { registerPassword } from "@convex-dev/auth/components/password/test";
import { registerUsername } from "@convex-dev/auth/components/username/test";
import { convexTest } from "convex-test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CONFIG } from "../src/config";
import { api } from "../convex/_generated/api";
import schema from "../convex/schema";

const modules = import.meta.glob("../convex/**/*.*s");
const PASSWORD = "correct horse battery staple";

const list = {
  data: [
    { id: "typesafe/jev-router", context_length: 1_000_000 },
    { id: "openai/gpt-4o", context_length: 128_000 },
    { id: "anthropic/claude-sonnet-4.5", context_length: 200_000 },
  ],
};

function setup() {
  const t = convexTest(schema, modules);
  registerCore(t);
  registerPassword(t);
  registerUsername(t);
  return t;
}

type T = ReturnType<typeof setup>;

async function userWithRole(t: T, username: string, role: "admin" | "member" | undefined) {
  const result = await t.mutation(api.auth.signUpWithUsernamePassword, { username, password: PASSWORD });
  if (result.status !== "complete") throw new Error("Sign-up failed.");
  await t.run(async (ctx) => {
    const last = (await ctx.db.query("users").collect()).at(-1);
    if (!last) throw new Error("No user row.");
    await ctx.db.patch(last._id, { role, testUser: false, name: username });
  });
  return t.withIdentity(sessionIdentity(result.tokens));
}

const rows = (t: T) => t.run(async (ctx) => ctx.db.query("modelConfig").collect());
const log = (t: T) => t.run(async (ctx) => ctx.db.query("modelConfigLog").collect());

describe("admin model form", () => {
  beforeEach(() => {
    vi.stubEnv("ENVIRONMENT", "e2e");
    vi.stubEnv("CONVEX_CLOUD_URL", "http://127.0.0.1:3210");
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify(list), { status: 200 })));
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it("lets an admin change the model of each step, with its context limit", async () => {
    const t = setup();
    const admin = await userWithRole(t, "ada", "admin");
    await admin.action(api.modelConfig.change, { step: "verify", model: "typesafe/jev-router" });
    await admin.action(api.modelConfig.change, { step: "classify", model: "openai/gpt-4o" });
    const current = await admin.query(api.modelConfig.current, {});
    expect(current).toEqual([
      { step: "classify", model: "openai/gpt-4o", contextTokens: 128_000, isDefault: false },
      { step: "extract", model: CONFIG.models.extract, contextTokens: 128_000, isDefault: true },
      { step: "verify", model: "typesafe/jev-router", contextTokens: 1_000_000, isDefault: false },
    ]);
  });

  it("gives the verify step the default from the config", async () => {
    const t = setup();
    const admin = await userWithRole(t, "ada", "admin");
    const verify = (await admin.query(api.modelConfig.current, {})).find((r) => r.step === "verify");
    expect(verify).toMatchObject({ model: CONFIG.crossCheck.model, isDefault: true });
  });

  it("refuses a member", async () => {
    const t = setup();
    const member = await userWithRole(t, "mia", "member");
    await expect(member.action(api.modelConfig.change, { step: "extract", model: "openai/gpt-4o" })).rejects.toThrow(/Only an admin/);
    expect(await rows(t)).toEqual([]);
    expect(await log(t)).toEqual([]);
  });

  it("refuses a user with no role and a caller who is not signed in", async () => {
    const t = setup();
    const pending = await userWithRole(t, "pat", undefined);
    await expect(pending.action(api.modelConfig.change, { step: "extract", model: "openai/gpt-4o" })).rejects.toThrow(/no role/);
    await expect(t.action(api.modelConfig.change, { step: "extract", model: "openai/gpt-4o" })).rejects.toThrow(/Sign in first/);
    expect(await rows(t)).toEqual([]);
  });

  it("refuses a model id that has a bad shape, or that OpenRouter does not list", async () => {
    const t = setup();
    const admin = await userWithRole(t, "ada", "admin");
    await expect(admin.action(api.modelConfig.change, { step: "extract", model: "no-vendor" })).rejects.toThrow();
    await expect(admin.action(api.modelConfig.change, { step: "extract", model: "   " })).rejects.toThrow();
    await expect(admin.action(api.modelConfig.change, { step: "extract", model: "x/" + "a".repeat(CONFIG.limits.maxModelIdChars) })).rejects.toThrow();
    await expect(admin.action(api.modelConfig.change, { step: "extract", model: "vendor/unlisted" })).rejects.toThrow(/not in the OpenRouter/);
    expect(await rows(t)).toEqual([]);
    expect(await log(t)).toEqual([]);
  });

  it("writes one log row for each change with who, when, old and new", async () => {
    const t = setup();
    const admin = await userWithRole(t, "ada", "admin");
    const before = Date.now();
    await admin.action(api.modelConfig.change, { step: "extract", model: "typesafe/jev-router" });
    await admin.action(api.modelConfig.change, { step: "extract", model: "anthropic/claude-sonnet-4.5" });
    const entries = await log(t);
    expect(entries).toHaveLength(2);
    expect(entries[0]).toMatchObject({ step: "extract", oldModel: CONFIG.models.extract, newModel: "typesafe/jev-router", changedByName: "ada" });
    expect(entries[1]).toMatchObject({ oldModel: "typesafe/jev-router", newModel: "anthropic/claude-sonnet-4.5" });
    expect(entries[0]?.changedBy).not.toBeNull();
    expect(entries[0]?.changedAt).toBeGreaterThanOrEqual(before);
  });

  it("writes no log row when the model does not change", async () => {
    const t = setup();
    const admin = await userWithRole(t, "ada", "admin");
    await admin.action(api.modelConfig.change, { step: "extract", model: CONFIG.models.extract });
    expect(await log(t)).toEqual([]);
    expect(await rows(t)).toEqual([]);
  });

  it("shows the log to a member, newest first and with a limit", async () => {
    const t = setup();
    const admin = await userWithRole(t, "ada", "admin");
    const member = await userWithRole(t, "mia", "member");
    await t.run(async (ctx) => {
      const tenantId = (await ctx.db.query("users").first())?.tenantId;
      if (!tenantId) throw new Error("No tenant.");
      for (let i = 0; i < CONFIG.limits.modelLogRows + 5; i++) {
        await ctx.db.insert("modelConfigLog", { tenantId, step: "extract", oldModel: "a/b", newModel: "c/d", changedBy: null, changedByName: `n${i}`, changedAt: i });
      }
    });
    await admin.action(api.modelConfig.change, { step: "extract", model: "typesafe/jev-router" });
    const history = await member.query(api.modelConfig.history, {});
    expect(history).toHaveLength(CONFIG.limits.modelLogRows);
    expect(history[0]).toMatchObject({ changedByName: "ada", newModel: "typesafe/jev-router" });
  });

  it("lets a member read the models but not change them", async () => {
    const t = setup();
    const member = await userWithRole(t, "mia", "member");
    expect(await member.query(api.modelConfig.current, {})).toHaveLength(3);
  });
});
