import { vGithubProfile } from "@convex-dev/auth/methods/github/server";
import { v } from "convex/values";
import { CONFIG } from "../src/config";
import { TEST_USER_NAME } from "../src/lib/access";
import { internalMutation } from "./_generated/server";
import { adminMutation, adminQuery, openQuery, signedInQuery, testSignInOpen } from "./lib/guard";
import { vRole } from "./schema";

export const createGithubUser = internalMutation({
  args: { method: v.object({ name: v.literal("github"), profile: vGithubProfile }) },
  returns: v.id("users"),
  handler: async (ctx, { method: { profile } }) => {
    const prior = await ctx.db
      .query("users")
      .withIndex("by_github_id", (q) => q.eq("githubId", profile.id))
      .first();
    if (prior) return prior._id;
    return ctx.db.insert("users", { githubId: profile.id, login: profile.login, name: profile.name ?? profile.login });
  },
});

export const createTestUser = internalMutation({
  args: { method: v.object({ name: v.literal("usernamePassword"), profile: v.object({}) }) },
  returns: v.id("users"),
  handler: async (ctx) => {
    if (!testSignInOpen()) throw new Error("Test sign-up works only on a local e2e deployment.");
    return ctx.db.insert("users", { name: TEST_USER_NAME, role: "admin", testUser: true });
  },
});

export const checkTestSignIn = internalMutation({
  args: { method: v.object({ name: v.literal("usernamePassword"), profile: v.object({}) }), userId: v.id("users") },
  returns: v.null(),
  handler: async (ctx, { userId }) => {
    const user = await ctx.db.get(userId);
    if (user?.testUser !== true || !testSignInOpen()) throw new Error("Test sign-in works only on a local e2e deployment.");
    return null;
  },
});

export const testSignIn = openQuery({
  args: {},
  handler: async () => testSignInOpen(),
});

export const me = signedInQuery({
  args: {},
  handler: async (ctx) => ({ id: ctx.caller.user._id, name: ctx.caller.user.name ?? null, role: ctx.caller.role }),
});

export const list = adminQuery({
  args: {},
  handler: async (ctx) => {
    const rows = await ctx.db.query("users").take(CONFIG.limits.listUsers);
    return rows.map((u) => ({ id: u._id, name: u.name ?? null, login: u.login ?? null, role: u.role ?? null }));
  },
});

export const setRole = adminMutation({
  args: { userId: v.id("users"), role: v.union(vRole, v.null()) },
  handler: async (ctx, { userId, role }) => {
    if (userId === ctx.caller.user._id) throw new Error("An admin cannot change their own role.");
    const user = await ctx.db.get(userId);
    if (!user) throw new Error("User not found.");
    await ctx.db.patch(userId, { role: role ?? undefined });
  },
});

export const grantRole = internalMutation({
  args: { login: v.string(), role: v.union(vRole, v.null()) },
  handler: async (ctx, { login, role }) => {
    const user = await ctx.db
      .query("users")
      .withIndex("by_login", (q) => q.eq("login", login))
      .unique();
    if (!user) throw new Error(`No user with the GitHub login ${login}. The user must sign in once first.`);
    await ctx.db.patch(user._id, { role: role ?? undefined });
    return { userId: user._id, role };
  },
});
