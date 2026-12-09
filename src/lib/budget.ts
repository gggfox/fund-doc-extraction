import { CONFIG } from "../config";
import type { LlmUsage } from "./llm";
import type { Issue } from "./types";

export function budgetIssue(used: LlmUsage): Issue | null {
  const tokens = used.promptTokens + used.completionTokens;
  if (tokens >= CONFIG.limits.maxTokensPerDoc) {
    return { path: "budget", code: "budget_exceeded", message: `Token limit reached: ${tokens}.` };
  }
  if (used.costUsd !== null && used.costUsd >= CONFIG.limits.maxCostUsdPerDoc) {
    return { path: "budget", code: "budget_exceeded", message: `Cost limit reached: ${used.costUsd} USD.` };
  }
  return null;
}
