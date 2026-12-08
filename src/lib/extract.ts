import { z } from "zod";
import { CONFIG } from "../config";
import { addUsage, ZERO_USAGE, type LlmClient, type LlmUsage } from "./llm";
import { parseWithNumberCoercion } from "./normalize";

const SYSTEM = `You extract fields from a document.
For each field give: value, status, evidence and confidence.
- status "found": the value is in the text. evidence.quote must copy the text exactly. evidence.page is the page number.
- status "not_found": the text has no value. Set value and evidence to null.
- status "ambiguous": the text has conflicting values. Give the best value and evidence.
Never guess. Never invent a quote.`;

export class ExtractionError extends Error {}

export type ExtractResult = { doc: unknown; usage: LlmUsage; validationRetries: number };

export async function extract(
  context: string,
  llm: LlmClient,
  def: { schema: z.ZodType; instructions: string },
  name: string,
): Promise<ExtractResult> {
  const jsonSchema = z.toJSONSchema(def.schema);
  const base = `${def.instructions}\n\nDocument:\n${context}`;
  let user = base;
  let lastError = "";
  let usage = ZERO_USAGE;
  for (let attempt = 0; attempt <= CONFIG.limits.extractValidationRetries; attempt++) {
    const res = await llm.completeJson({
      model: CONFIG.models.extract,
      system: SYSTEM,
      user,
      schemaName: name,
      jsonSchema,
    });
    usage = addUsage(usage, res.usage);
    try {
      return { doc: parseWithNumberCoercion(def.schema, JSON.parse(res.text)), usage, validationRetries: attempt };
    } catch (e) {
      lastError = e instanceof Error ? e.message : String(e);
      user = `${base}\n\nYour previous answer failed validation:\n${lastError.slice(0, 2000)}\nFix it.`;
    }
  }
  throw new ExtractionError(`Validation failed after retry: ${lastError.slice(0, 500)}`);
}
