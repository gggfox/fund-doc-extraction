import { z } from "zod";
import { CONFIG } from "../config";
import type { LlmClient } from "./llm";
import type { Page } from "./types";
import { pagesToPrompt } from "./parse";

const SYSTEM = `You extract fields from a document.
For each field give: value, status, evidence and confidence.
- status "found": the value is in the text. evidence.quote must copy the text exactly. evidence.page is the page number.
- status "not_found": the text has no value. Set value and evidence to null.
- status "ambiguous": the text has conflicting values. Give the best value and evidence.
Never guess. Never invent a quote.`;

export class ExtractionError extends Error {}

export async function extract(
  pages: Page[],
  llm: LlmClient,
  def: { schema: z.ZodType; instructions: string },
  name: string,
): Promise<unknown> {
  const jsonSchema = z.toJSONSchema(def.schema);
  const base = `${def.instructions}\n\nDocument:\n${pagesToPrompt(pages, CONFIG.limits.maxPromptChars)}`;
  let user = base;
  let lastError = "";
  for (let attempt = 0; attempt <= CONFIG.limits.extractValidationRetries; attempt++) {
    const raw = await llm.completeJson({
      model: CONFIG.models.extract,
      system: SYSTEM,
      user,
      schemaName: name,
      jsonSchema,
    });
    try {
      return def.schema.parse(JSON.parse(raw));
    } catch (e) {
      lastError = e instanceof Error ? e.message : String(e);
      user = `${base}\n\nYour previous answer failed validation:\n${lastError.slice(0, 2000)}\nFix it.`;
    }
  }
  throw new ExtractionError(`Validation failed after retry: ${lastError.slice(0, 500)}`);
}
