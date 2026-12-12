import { getAuthUserId } from "@convex-dev/auth/server";
import { customAction, customCtx, customCtxAndArgs, customMutation, customQuery } from "convex-helpers/server/customFunctions";
import { wrapDatabaseReader, wrapDatabaseWriter, type Rules } from "convex-helpers/server/rowLevelSecurity";
import { makeFunctionReference } from "convex/server";
import { v } from "convex/values";
import { DENIAL_MESSAGES, decideAccess, testSignInAllowed, type Need, type Role } from "../../src/lib/access";
import { authorizeImport } from "../../src/lib/golden";
import type { DataModel, Doc, Id } from "../_generated/dataModel";
import { action, internalMutation, internalQuery, mutation, query, type MutationCtx, type QueryCtx } from "../_generated/server";
import { convexEnv } from "../env";

export type GuardKind = "member" | "admin" | "signedIn" | "service" | "open";

export type Caller = { user: Doc<"users">; role: Role | null };

export type TenantId = Id<"tenants">;
export type TenantQueryCtx = QueryCtx & { tenantId: TenantId };
export type TenantMutationCtx = MutationCtx & { tenantId: TenantId };

export const DEFAULT_TENANT_SLUG = "default";

const GUARDED = new WeakMap<object, GuardKind>();

export function guardKind(fn: unknown): GuardKind | undefined {
  return isKey(fn) ? GUARDED.get(fn) : undefined;
}

function isKey(value: unknown): value is object {
  return (typeof value === "object" || typeof value === "function") && value !== null;
}

function tagged<B extends (...args: never[]) => unknown>(builder: B, kind: GuardKind): B {
  return new Proxy(builder, {
    apply(target, thisArg, argArray) {
      const fn: unknown = Reflect.apply(target, thisArg, argArray);
      if (isKey(fn)) GUARDED.set(fn, kind);
      return fn;
    },
  });
}

export function markPublic<F extends object>(fn: F): F {
  GUARDED.set(fn, "open");
  return fn;
}

export function testSignInOpen(): boolean {
  const env = convexEnv();
  return testSignInAllowed({ ENVIRONMENT: env.ENVIRONMENT, CONVEX_CLOUD_URL: env.CONVEX_CLOUD_URL });
}

export function authorize(user: Doc<"users"> | null, need: Need): Caller {
  const access = decideAccess(user, need, testSignInOpen());
  if (!access.ok) throw new Error(DENIAL_MESSAGES[access.denial]);
  if (user === null) throw new Error(DENIAL_MESSAGES.signed_out);
  return { user, role: access.role };
}

export async function loadCaller(ctx: QueryCtx): Promise<Doc<"users"> | null> {
  const userId = await getAuthUserId(ctx);
  return userId === null ? null : ctx.db.get(userId);
}

type Scope = { tenantId: TenantId };
type Owned = { tenantId?: TenantId | undefined };

const own = async (scope: Scope, doc: Owned) => doc.tenantId === scope.tenantId;
const never = async () => false;
const owned = { read: own, modify: own, insert: own };

export const TENANT_RULES: Required<Rules<Scope, DataModel>> = {
  tenants: { read: async (scope, doc) => doc._id === scope.tenantId, modify: never, insert: never },
  users: { read: own, modify: own, insert: never },
  jobs: owned,
  modelConfig: owned,
  modelConfigLog: owned,
  pages: owned,
  extractionRuns: owned,
  stepRuns: owned,
  referenceNodes: owned,
  referenceEdges: owned,
  fieldEvidence: owned,
  evalRuns: owned,
  evalCases: owned,
  goldenLabels: owned,
};

const DENY = { defaultPolicy: "deny" } as const;

export function tenantReader(ctx: QueryCtx, tenantId: TenantId) {
  return { tenantId, db: wrapDatabaseReader({ tenantId }, ctx.db, TENANT_RULES, DENY) };
}

export function tenantWriter(ctx: MutationCtx, tenantId: TenantId) {
  return { tenantId, db: wrapDatabaseWriter({ tenantId }, ctx.db, TENANT_RULES, DENY) };
}

function callerTenant(caller: Caller): TenantId {
  const { tenantId } = caller.user;
  if (tenantId === undefined) throw new Error(DENIAL_MESSAGES.no_tenant);
  return tenantId;
}

async function storageClaimed(ctx: QueryCtx, storageId: Id<"_storage">): Promise<boolean> {
  const job = await ctx.db
    .query("jobs")
    .withIndex("by_storage", (q) => q.eq("storageId", storageId))
    .first();
  return job !== null;
}

const queryFor = (need: Need) =>
  customQuery(
    query,
    customCtx(async (ctx) => {
      const caller = authorize(await loadCaller(ctx), need);
      return { caller, ...tenantReader(ctx, callerTenant(caller)) };
    }),
  );

const mutationFor = (need: Need) =>
  customMutation(
    mutation,
    customCtx(async (ctx) => {
      const caller = authorize(await loadCaller(ctx), need);
      return { caller, storageClaimed: (id: Id<"_storage">) => storageClaimed(ctx, id), ...tenantWriter(ctx, callerTenant(caller)) };
    }),
  );

const currentUser = makeFunctionReference<"query", Record<string, never>, Doc<"users"> | null>("users:current");

const actionFor = (need: Need) =>
  customAction(action, {
    args: {},
    input: async (ctx) => {
      const caller = authorize(await ctx.runQuery(currentUser, {}), need);
      return { ctx: { caller, tenantId: callerTenant(caller) }, args: {} };
    },
  });

const signedInFor = customQuery(query, customCtx(async (ctx) => ({ caller: authorize(await loadCaller(ctx), "signedIn"), db: null })));

export const openQuery = tagged(query, "open");
export const signedInQuery = tagged(signedInFor, "signedIn");
export const memberQuery = tagged(queryFor("member"), "member");
export const memberMutation = tagged(mutationFor("member"), "member");
export const adminQuery = tagged(queryFor("admin"), "admin");
export const adminMutation = tagged(mutationFor("admin"), "admin");
export const adminAction = tagged(actionFor("admin"), "admin");

export async function tenantIdForSlug(ctx: QueryCtx, slug: string): Promise<TenantId> {
  const tenant = await ctx.db
    .query("tenants")
    .withIndex("by_slug", (q) => q.eq("slug", slug))
    .unique();
  if (!tenant) throw new Error(`No tenant with the slug ${slug}. Run migrations:backfillTenants first.`);
  return tenant._id;
}

const SLUG = /^[a-z0-9][a-z0-9-]{0,62}$/;

export async function ensureTenant(ctx: MutationCtx, slug: string, name: string): Promise<TenantId> {
  if (!SLUG.test(slug)) throw new Error("A tenant slug uses lowercase letters, digits and hyphens.");
  const prior = await ctx.db
    .query("tenants")
    .withIndex("by_slug", (q) => q.eq("slug", slug))
    .unique();
  if (prior) return prior._id;
  return ctx.db.insert("tenants", { slug, name: name.slice(0, 200), createdAt: Date.now() });
}

export const ensureDefaultTenant = (ctx: MutationCtx) => ensureTenant(ctx, DEFAULT_TENANT_SLUG, "Default fund");

const serviceArgs = { token: v.string() };

function checkToken(token: string): void {
  authorizeImport(token, convexEnv().EVAL_INGEST_TOKEN);
}

const serviceQueryCtx = customCtxAndArgs({
  args: serviceArgs,
  input: async (ctx: QueryCtx, { token }: { token: string }) => {
    checkToken(token);
    return { ctx: tenantReader(ctx, await tenantIdForSlug(ctx, DEFAULT_TENANT_SLUG)), args: {} };
  },
});

const serviceMutationCtx = customCtxAndArgs({
  args: serviceArgs,
  input: async (ctx: MutationCtx, { token }: { token: string }) => {
    checkToken(token);
    return { ctx: tenantWriter(ctx, await ensureDefaultTenant(ctx)), args: {} };
  },
});

export const serviceQuery = tagged(customQuery(query, serviceQueryCtx), "service");
export const serviceMutation = tagged(customMutation(mutation, serviceMutationCtx), "service");

const tenantArgs = { tenantId: v.id("tenants") };

async function existingTenant(ctx: QueryCtx, tenantId: TenantId): Promise<TenantId> {
  if ((await ctx.db.get(tenantId)) === null) throw new Error("Tenant not found.");
  return tenantId;
}

export const tenantInternalQuery = customQuery(
  internalQuery,
  customCtxAndArgs({
    args: tenantArgs,
    input: async (ctx: QueryCtx, { tenantId }: { tenantId: TenantId }) => ({
      ctx: tenantReader(ctx, await existingTenant(ctx, tenantId)),
      args: {},
    }),
  }),
);

export const tenantInternalMutation = customMutation(
  internalMutation,
  customCtxAndArgs({
    args: tenantArgs,
    input: async (ctx: MutationCtx, { tenantId }: { tenantId: TenantId }) => ({
      ctx: tenantWriter(ctx, await existingTenant(ctx, tenantId)),
      args: {},
    }),
  }),
);
