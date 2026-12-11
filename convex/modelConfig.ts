import { v } from "convex/values";
import { CONFIG } from "../src/config";
import { openRouterBaseUrl } from "../src/lib/env";
import { DEFAULT_MODEL_SETTINGS, lookupOpenRouterModel, MODEL_STEPS, ModelIdSchema, resolveModelSettings, toWire, type ModelSettings } from "../src/lib/modelConfig";
import { internal } from "./_generated/api";
import { internalAction } from "./_generated/server";
import { memberQuery, tenantInternalMutation, tenantInternalQuery, type TenantQueryCtx } from "./lib/guard";
import { convexEnv } from "./env";

const vStep = v.union(v.literal("classify"), v.literal("extract"));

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

export const save = tenantInternalMutation({
  args: { step: vStep, model: v.string(), contextTokens: v.number() },
  handler: async (ctx, { step, model, contextTokens }) => {
    const row = { tenantId: ctx.tenantId, step, model: ModelIdSchema.parse(model), contextTokens, updatedAt: Date.now() };
    const prior = await ctx.db
      .query("modelConfig")
      .withIndex("by_tenant_step", (q) => q.eq("tenantId", ctx.tenantId).eq("step", step))
      .first();
    if (prior) await ctx.db.patch(prior._id, row);
    else await ctx.db.insert("modelConfig", row);
  },
});

export const setModel = internalAction({
  args: { tenantId: v.id("tenants"), step: vStep, model: v.string() },
  handler: async (ctx, { tenantId, step, model }): Promise<{ step: string; model: string; contextTokens: number }> => {
    const found = await lookupOpenRouterModel(openRouterBaseUrl(convexEnv()) ?? CONFIG.openRouterBaseUrl, model);
    await ctx.runMutation(internal.modelConfig.save, { tenantId, step, model: found.id, contextTokens: found.contextTokens });
    return { step, model: found.id, contextTokens: found.contextTokens };
  },
});
