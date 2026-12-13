import { z } from "zod";
import { CONFIG } from "../config";
import { fitsContext } from "./tokens";

export const MODEL_STEPS = ["classify", "extract", "verify"] as const;
export type ModelStep = (typeof MODEL_STEPS)[number];

export const ModelIdSchema = z
  .string()
  .trim()
  .min(1)
  .max(CONFIG.limits.maxModelIdChars)
  .regex(/^[a-z0-9][\w.-]*\/[\w.:-]+$/i, "Model id must look like vendor/model.");

export const ModelSetSchema = z.strictObject({ classify: ModelIdSchema, extract: ModelIdSchema, verify: ModelIdSchema });
export type ModelSet = z.infer<typeof ModelSetSchema>;

export const StoredModelSetSchema = z.strictObject({ classify: ModelIdSchema, extract: ModelIdSchema, verify: ModelIdSchema.optional() });
export type StoredModelSet = z.infer<typeof StoredModelSetSchema>;

export type ModelSettings = { models: ModelSet; contextTokens: ReadonlyMap<string, number> };

export type ModelSettingsWire = { models: ModelSet; contextTokens: Record<string, number> };

export const toWire = (s: ModelSettings): ModelSettingsWire => ({ models: s.models, contextTokens: Object.fromEntries(s.contextTokens) });
export const fromWire = (w: ModelSettingsWire): ModelSettings => ({ models: w.models, contextTokens: new Map(Object.entries(w.contextTokens)) });

export const DEFAULT_MODEL_SETTINGS: ModelSettings = {
  models: ModelSetSchema.parse(CONFIG.models),
  contextTokens: new Map(CONFIG.contextTokens),
};

const ModelRowSchema = z.strictObject({
  step: z.enum(MODEL_STEPS),
  model: ModelIdSchema,
  contextTokens: z.number().int().positive(),
});
export type ModelRow = z.infer<typeof ModelRowSchema>;

export function parseModelRow(row: unknown): ModelRow {
  return ModelRowSchema.parse(row);
}

export function resolveModelSettings(rows: readonly unknown[]): ModelSettings {
  if (rows.length > MODEL_STEPS.length) throw new Error("Model config has more rows than steps.");
  const models: Record<string, string> = { ...DEFAULT_MODEL_SETTINGS.models };
  const contextTokens = new Map(DEFAULT_MODEL_SETTINGS.contextTokens);
  const seen = new Set<ModelStep>();
  for (const raw of rows) {
    const row = parseModelRow(raw);
    if (seen.has(row.step)) throw new Error(`Model config has two rows for step ${row.step}.`);
    seen.add(row.step);
    models[row.step] = row.model;
    contextTokens.set(row.model, row.contextTokens);
  }
  return { models: ModelSetSchema.parse(models), contextTokens };
}

const OpenRouterListSchema = z.object({
  data: z.array(z.object({ id: z.string(), context_length: z.number().int().positive().nullable() })).max(CONFIG.limits.maxOpenRouterModels),
});

export function findOpenRouterModel(payload: unknown, id: string): { id: string; contextTokens: number } {
  const list = OpenRouterListSchema.parse(payload);
  const found = list.data.find((m) => m.id === id);
  if (!found) throw new Error(`Model ${id} is not in the OpenRouter model list.`);
  if (found.context_length === null) throw new Error(`Model ${id} has no context limit in the OpenRouter model list.`);
  return { id: found.id, contextTokens: found.context_length };
}

export async function lookupOpenRouterModel(baseUrl: string, id: string): Promise<{ id: string; contextTokens: number }> {
  const res = await fetch(`${baseUrl}/models`, { signal: AbortSignal.timeout(CONFIG.limits.llmTimeoutMs) });
  if (!res.ok) throw new Error(`OpenRouter model list failed with status ${res.status}.`);
  return findOpenRouterModel(await res.json(), ModelIdSchema.parse(id));
}

const MODEL_FLAG = /^--(classify|extract|verify)-model=(.*)$/;

export function parseModelFlags(argv: readonly string[]): { step: ModelStep; model: string }[] {
  const out = new Map<ModelStep, string>();
  for (const arg of argv) {
    const m = MODEL_FLAG.exec(arg);
    if (!m) continue;
    const step = z.enum(MODEL_STEPS).parse(m[1]);
    if (out.has(step)) throw new Error(`The flag --${step}-model is given two times.`);
    out.set(step, ModelIdSchema.parse(m[2]));
  }
  return [...out].map(([step, model]) => ({ step, model }));
}

export function stepModelKey(models: StoredModelSet): string {
  return models.verify === undefined ? `${models.classify}+${models.extract}` : `${models.classify}+${models.extract}+${models.verify}`;
}

export function fallbackModels(step: ModelStep, primary: string, prompt: string, windows: ReadonlyMap<string, number>): string[] {
  return CONFIG.modelFallbacks[step].filter((m) => m !== primary && windows.has(m) && fitsContext(m, prompt, windows).fits);
}

export type ModelPrice = { input: number; output: number };

export function modelPrice(model: string): ModelPrice | null {
  return CONFIG.pricesUsdPerMillionTokens.get(model) ?? null;
}
