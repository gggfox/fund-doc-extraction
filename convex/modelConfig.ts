import { v } from "convex/values";
import { CONFIG } from "../src/config";
import { openRouterBaseUrl } from "../src/lib/env";
import { DEFAULT_MODEL_SETTINGS, lookupOpenRouterModel, MODEL_STEPS, ModelIdSchema, resolveModelSettings, toWire, type ModelSettings } from "../src/lib/modelConfig";
import { internal } from "./_generated/api";
import { internalAction, internalMutation, internalQuery, type QueryCtx } from "./_generated/server";
import { memberQuery } from "./lib/guard";
import { convexEnv } from "./env";

export async function readModelSettings(ctx: QueryCtx): Promise<ModelSettings> {
  const rows = await ctx.db.query("modelConfig").take(MODEL_STEPS.length + 1);
  return resolveModelSettings(rows.map(({ step, model, contextTokens }) => ({ step, model, contextTokens })));
}

export const get = internalQuery({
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

export const save = internalMutation({
  args: { step: v.union(v.literal("classify"), v.literal("extract")), model: v.string(), contextTokens: v.number() },
  handler: async (ctx, { step, model, contextTokens }) => {
    const row = { step, model: ModelIdSchema.parse(model), contextTokens, updatedAt: Date.now() };
    const prior = await ctx.db.query("modelConfig").withIndex("by_step", (q) => q.eq("step", step)).first();
    if (prior) await ctx.db.patch(prior._id, row);
    else await ctx.db.insert("modelConfig", row);
  },
});

export const setModel = internalAction({
  args: { step: v.union(v.literal("classify"), v.literal("extract")), model: v.string() },
  handler: async (ctx, { step, model }): Promise<{ step: string; model: string; contextTokens: number }> => {
    const found = await lookupOpenRouterModel(openRouterBaseUrl(convexEnv()) ?? CONFIG.openRouterBaseUrl, model);
    await ctx.runMutation(internal.modelConfig.save, { step, model: found.id, contextTokens: found.contextTokens });
    return { step, model: found.id, contextTokens: found.contextTokens };
  },
});
