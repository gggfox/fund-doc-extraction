import { getAuthUserId } from "@convex-dev/auth/server";
import { customCtx, customCtxAndArgs, customMutation, customQuery } from "convex-helpers/server/customFunctions";
import { v } from "convex/values";
import { DENIAL_MESSAGES, decideAccess, testSignInAllowed, type Need, type Role } from "../../src/lib/access";
import { authorizeImport } from "../../src/lib/golden";
import type { Doc } from "../_generated/dataModel";
import { mutation, query, type QueryCtx } from "../_generated/server";
import { convexEnv } from "../env";

export type GuardKind = "member" | "admin" | "signedIn" | "service" | "open";

export type Caller = { user: Doc<"users">; role: Role | null };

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

const queryFor = (need: Need) => customQuery(query, customCtx(async (ctx) => ({ caller: authorize(await loadCaller(ctx), need) })));
const mutationFor = (need: Need) => customMutation(mutation, customCtx(async (ctx) => ({ caller: authorize(await loadCaller(ctx), need) })));
export const openQuery = tagged(query, "open");
export const signedInQuery = tagged(queryFor("signedIn"), "signedIn");
export const memberQuery = tagged(queryFor("member"), "member");
export const memberMutation = tagged(mutationFor("member"), "member");
export const adminQuery = tagged(queryFor("admin"), "admin");
export const adminMutation = tagged(mutationFor("admin"), "admin");

const serviceArgs = customCtxAndArgs({
  args: { token: v.string() },
  input: async (_ctx: object, { token }: { token: string }) => {
    authorizeImport(token, convexEnv().EVAL_INGEST_TOKEN);
    return { ctx: {}, args: {} };
  },
});

export const serviceQuery = tagged(customQuery(query, serviceArgs), "service");
export const serviceMutation = tagged(customMutation(mutation, serviceArgs), "service");
