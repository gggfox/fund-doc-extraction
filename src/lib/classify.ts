import { z } from "zod";
import { CONFIG } from "../config";
import type { LlmClient, LlmUsage } from "./llm";
import { pagesToPrompt } from "./parse";
import { CLASSIFY_SYSTEM } from "./schemas/classify";
import { completeValidated } from "./structured";
import { ClassificationSchema, type Classification, type Page } from "./types";

export function classifyPrompt(pages: Page[]): string {
  const { classifyPages, classifyChars } = CONFIG.limits;
  return pagesToPrompt(pages.slice(0, classifyPages), classifyChars);
}

export function classifyRequest(pages: Page[], model: string, fallbacks: readonly string[] = []) {
  return {
    model,
    fallbacks,
    system: CLASSIFY_SYSTEM,
    user: classifyPrompt(pages),
    schemaName: "classification",
    jsonSchema: z.toJSONSchema(ClassificationSchema),
  };
}

export async function classify(
  pages: Page[],
  llm: LlmClient,
  model: string = CONFIG.models.classify,
  fallbacks: readonly string[] = [],
): Promise<{ classification: Classification; usage: LlmUsage; validationRetries: number; model: string }> {
  const r = await completeValidated(llm, classifyRequest(pages, model, fallbacks), (json) => ClassificationSchema.parse(json));
  return { classification: r.value, usage: r.usage, validationRetries: r.validationRetries, model: r.model };
}
