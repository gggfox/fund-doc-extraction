import { CONFIG } from "../config";

export function estimateTokens(text: string): number {
  return Math.ceil(text.length / CONFIG.limits.charsPerToken);
}

export function contextBudgetTokens(model: string, windows: ReadonlyMap<string, number> = CONFIG.contextTokens): number {
  const window = windows.get(model);
  if (window === undefined) throw new Error(`No context window is set for model ${model}.`);
  return window - CONFIG.limits.maxOutputTokens - CONFIG.limits.promptOverheadTokens;
}

export type FitResult = { fits: boolean; tokens: number; budget: number };

export function fitsContext(model: string, text: string, windows: ReadonlyMap<string, number> = CONFIG.contextTokens): FitResult {
  const tokens = estimateTokens(text);
  const budget = contextBudgetTokens(model, windows);
  return { fits: tokens <= budget, tokens, budget };
}
