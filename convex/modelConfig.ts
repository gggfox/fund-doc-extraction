import { v } from "convex/values";
import { CONFIG } from "../src/config";
import { openRouterBaseUrl } from "../src/lib/env";
import { DEFAULT_MODEL_SETTINGS, lookupOpenRouterModel, MODEL_STEPS, ModelIdSchema, resolveModelSettings, toWire, type ModelSettings, type ModelStep } from "../src/lib/modelConfig";
import { internal } from "./_generated/api";
import { internalAction } from "./_generated/server";
import { adminAction, memberQuery, tenantInternalMutation, tenantInternalQuery, type TenantQueryCtx } from "./lib/guard";
import { convexEnv } from "./env";
import { vModelStep } from "./schema";


export async function readModelSettings(ctx: TenantQueryCtx): Promise<ModelSettings> {
  const rows = await ctx.db
    .query("modelConfig")
    .withIndex("by_tenant_step", (q) => q.eq("tenantId", ctx.tenantId))
    .take(MODEL_STEPS.length + 1);
  return resolveModelSettings(rows.map(({ step, model, contextTokens }) => ({ step, model, contextTokens })));
}

export const get = tenantInternalQuery({
  args: {},
  handler: async (ctx) => toWire(await readModelSettings(ctx)),
});

export const current = memberQuery({
  args: {},
  handler: async (ctx) => {
    const settings = await readModelSettings(ctx);
    return MODEL_STEPS.map((step) => {
      const model = settings.models[step];
      return {
        step,
        model,
        contextTokens: settings.contextTokens.get(model) ?? null,
        isDefault: model === DEFAULT_MODEL_SETTINGS.models[step],
      };
    });
  },
});

const vWho = { by: v.union(v.id("users"), v.null()), byName: v.string() };

export const save = tenantInternalMutation({
  args: { step: vModelStep, model: v.string(), contextTokens: v.number(), ...vWho },
  handler: async (ctx, { step, model, contextTokens, by, byName }) => {
    const parsed = ModelIdSchema.parse(model);
    const oldModel = (await readModelSettings(ctx)).models[step];
    if (oldModel === parsed) return { changed: false };
    const now = Date.now();
    const prior = await ctx.db
      .query("modelConfig")
      .withIndex("by_tenant_step", (q) => q.eq("tenantId", ctx.tenantId).eq("step", step))
      .first();
    const row = { tenantId: ctx.tenantId, step, model: parsed, contextTokens, updatedAt: now };
    if (prior) await ctx.db.patch(prior._id, row);
    else await ctx.db.insert("modelConfig", row);
    await ctx.db.insert("modelConfigLog", { tenantId: ctx.tenantId, step, oldModel, newModel: parsed, changedBy: by, changedByName: byName, changedAt: now });
    return { changed: true };
  },
});

export const history = memberQuery({
  args: {},
  handler: async (ctx) => {
    const rows = await ctx.db
      .query("modelConfigLog")
      .withIndex("by_tenant_changed_at", (q) => q.eq("tenantId", ctx.tenantId))
      .order("desc")
      .take(CONFIG.limits.modelLogRows);
    return rows.map(({ _id, step, oldModel, newModel, changedByName, changedAt }) => ({ id: _id, step, oldModel, newModel, changedByName, changedAt }));
  },
});

type Changed = { step: ModelStep; model: string; contextTokens: number };

async function lookup(model: string): Promise<{ id: string; contextTokens: number }> {
  return lookupOpenRouterModel(openRouterBaseUrl(convexEnv()) ?? CONFIG.openRouterBaseUrl, model);
}

export const change = adminAction({
  args: { step: vModelStep, model: v.string() },
  handler: async (ctx, { step, model }): Promise<Changed> => {
    const found = await lookup(model);
    const who = ctx.caller.user;
    await ctx.runMutation(internal.modelConfig.save, {
      tenantId: ctx.tenantId,
      step,
      model: found.id,
      contextTokens: found.contextTokens,
      by: who._id,
      byName: who.name ?? who.login ?? "unknown",
    });
    return { step, model: found.id, contextTokens: found.contextTokens };
  },
});

export const setModel = internalAction({
  args: { tenantId: v.id("tenants"), step: vModelStep, model: v.string() },
  handler: async (ctx, { tenantId, step, model }): Promise<Changed> => {
    const found = await lookup(model);
    await ctx.runMutation(internal.modelConfig.save, { tenantId, step, model: found.id, contextTokens: found.contextTokens, by: null, byName: "command line" });
    return { step, model: found.id, contextTokens: found.contextTokens };
  },
});
