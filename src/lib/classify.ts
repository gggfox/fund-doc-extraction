import { z } from "zod";
import { CONFIG } from "../config";
import type { LlmClient, LlmUsage } from "./llm";
import { ClassificationSchema, type Classification, type Page } from "./types";
import { pagesToPrompt } from "./parse";

const SYSTEM =
  'Classify the document. Use "w9" for an IRS Form W-9, "lpa" for a limited partnership agreement, "other" for anything else.';

export async function classify(pages: Page[], llm: LlmClient): Promise<{ classification: Classification; usage: LlmUsage }> {
  const { classifyPages, classifyChars } = CONFIG.limits;
  const res = await llm.completeJson({
    model: CONFIG.models.classify,
    system: SYSTEM,
    user: pagesToPrompt(pages.slice(0, classifyPages), classifyChars),
    schemaName: "classification",
    jsonSchema: z.toJSONSchema(ClassificationSchema),
  });
  return { classification: ClassificationSchema.parse(JSON.parse(res.text)), usage: res.usage };
}
