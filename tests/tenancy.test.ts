import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { convexTest } from "convex-test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { internal } from "../convex/_generated/api";
import { TENANT_RULES } from "../convex/lib/guard";
import schema from "../convex/schema";
import { CONFIG } from "../src/config";

const modules = import.meta.glob("../convex/**/*.*s");

const GLOBAL_LOOKUPS = new Set([
  "convex/users.ts:users:by_github_id",
  "convex/users.ts:users:by_login",
  "convex/lib/guard.ts:jobs:by_storage",
]);

const SCOPED = /^\s*\.withIndex\("(by_tenant\w*)",\s*\(q\)\s*=>\s*q\s*\.eq\("tenantId",\s*ctx\.tenantId\)/;
const ANY_INDEX = /^\s*\.withIndex\("(\w+)"/;

function convexFiles(dir = "convex"): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (name === "_generated") return [];
    if (statSync(path).isDirectory()) return convexFiles(path);
    return path.endsWith(".ts") ? [path] : [];
  });
}

export function unscopedReads(file: string, source: string): string[] {
  const found: string[] = [];
  for (const m of source.matchAll(/\.query\("(\w+)"\)/g)) {
    const table = m[1] ?? "";
    if (table === "tenants") continue;
    const rest = source.slice(m.index + m[0].length);
    if (SCOPED.test(rest)) continue;
    const index = ANY_INDEX.exec(rest)?.[1] ?? "none";
    if (!GLOBAL_LOOKUPS.has(`${file}:${table}:${index}`)) found.push(`${file}:${table}:${index}`);
  }
  return found;
}

const tableNames = Object.keys(schema.tables).sort();
const indexesOf = (table: string) => Object.entries(schema.tables).find(([n]) => n === table)?.[1][" indexes"]() ?? [];

describe("tenant coverage", () => {
  it("gives every table except tenants a tenantId index", () => {
    for (const table of tableNames.filter((t) => t !== "tenants")) {
      const first = indexesOf(table).map((i) => i.fields[0]);
      expect(first, table).toContain("tenantId");
    }
  });

  it("starts every by_tenant index with tenantId and lists the global indexes", () => {
    const global: string[] = [];
    for (const table of tableNames) {
      for (const index of indexesOf(table)) {
        if (index.indexDescriptor.startsWith("by_tenant")) expect(index.fields[0], `${table}.${index.indexDescriptor}`).toBe("tenantId");
        else global.push(`${table}.${index.indexDescriptor}`);
      }
    }
    expect(global.sort()).toEqual(["jobs.by_storage", "tenants.by_slug", "users.by_github_id", "users.by_login"]);
  });

  it("has a row rule for each table", () => {
    expect(Object.keys(TENANT_RULES).sort()).toEqual(tableNames);
  });

  it("reads each tenant table through a tenant index with the caller tenant", () => {
    const misses = convexFiles()
      .filter((f) => f !== "convex/migrations.ts")
      .flatMap((f) => unscopedReads(f, readFileSync(f, "utf8")));
    expect(misses).toEqual([]);
  });

  it("finds a read that skips the tenant index", () => {
    expect(unscopedReads("convex/x.ts", 'ctx.db.query("jobs").order("desc").take(5)')).toEqual(["convex/x.ts:jobs:none"]);
    expect(unscopedReads("convex/x.ts", 'ctx.db.query("jobs").withIndex("by_storage", (q) => q.eq("storageId", s))')).toEqual(["convex/x.ts:jobs:by_storage"]);
    expect(unscopedReads("convex/x.ts", 'ctx.db.query("jobs").withIndex("by_tenant", (q) => q.eq("tenantId", args.tenantId))')).toEqual(["convex/x.ts:jobs:by_tenant"]);
    expect(unscopedReads("convex/x.ts", 'ctx.db\n  .query("jobs")\n  .withIndex("by_tenant", (q) => q.eq("tenantId", ctx.tenantId))')).toEqual([]);
  });
});

describe("tenant backfill", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  const USERS = CONFIG.limits.tenantBackfillBatch + 5;

  async function seedUsers() {
    const t = convexTest(schema, modules);
    const other = await t.mutation(internal.tenants.create, { slug: "fund-b", name: "Fund B" });
    await t.run(async (ctx) => {
      for (let i = 0; i < USERS; i++) await ctx.db.insert("users", { name: `old ${i}`, role: "admin" });
      await ctx.db.insert("users", { tenantId: other, name: "tagged", role: "member" });
    });
    return { t, other };
  }

  const allUsers = (t: ReturnType<typeof convexTest>) => t.run(async (ctx) => ctx.db.query("users").collect());

  it("puts every untagged user in the default tenant and keeps every user", async () => {
    const { t, other } = await seedUsers();
    expect((await t.query(internal.migrations.backfillStatus, {})).done).toBe(false);
    const first = await t.mutation(internal.migrations.backfillTenants, {});
    expect(first).toMatchObject({ patched: CONFIG.limits.tenantBackfillBatch, more: true });
    await t.finishAllScheduledFunctions(() => vi.runAllTimers());
    expect(await t.query(internal.migrations.backfillStatus, {})).toMatchObject({ done: true });
    const users = await allUsers(t);
    expect(users).toHaveLength(USERS + 1);
    const fallback = (await t.query(internal.tenants.list, {})).find((x) => x.slug === "default")?.id;
    expect(users.filter((u) => u.tenantId === fallback)).toHaveLength(USERS);
    expect(users.filter((u) => u.tenantId === other).map((u) => u.name)).toEqual(["tagged"]);
  });

  it("does nothing on a second run", async () => {
    const { t } = await seedUsers();
    await t.mutation(internal.migrations.backfillTenants, {});
    await t.finishAllScheduledFunctions(() => vi.runAllTimers());
    const again = await t.mutation(internal.migrations.backfillTenants, {});
    expect(again).toMatchObject({ patched: 0, more: false });
    expect(await allUsers(t)).toHaveLength(USERS + 1);
    expect((await t.query(internal.tenants.list, {})).map((x) => x.slug).sort()).toEqual(["default", "fund-b"]);
  });
});
