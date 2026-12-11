import { v } from "convex/values";
import { CONFIG } from "../src/config";
import { internalMutation, internalQuery } from "./_generated/server";
import { ensureTenant } from "./lib/guard";

export const create = internalMutation({
  args: { slug: v.string(), name: v.string() },
  returns: v.id("tenants"),
  handler: (ctx, { slug, name }) => ensureTenant(ctx, slug, name),
});

export const list = internalQuery({
  args: {},
  handler: async (ctx) => {
    const rows = await ctx.db.query("tenants").take(CONFIG.limits.listTenants);
    return rows.map((t) => ({ id: t._id, slug: t.slug, name: t.name }));
  },
});
