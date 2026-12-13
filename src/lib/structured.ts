import { CONFIG } from "../config";
import { addUsage, ZERO_USAGE, type LlmClient, type LlmRequest, type LlmUsage } from "./llm";

export class ExtractionError extends Error {
  constructor(
    message: string,
    readonly usage: LlmUsage,
  ) {
    super(message);
    this.name = "ExtractionError";
  }
}

export type Validated<T> = { value: T; usage: LlmUsage; validationRetries: number; model: string };

export async function completeValidated<T>(
  llm: LlmClient,
  req: LlmRequest,
  parse: (json: unknown) => T,
): Promise<Validated<T>> {
  let user = req.user;
  let lastError = "";
  let usage = ZERO_USAGE;
  for (let attempt = 0; attempt <= CONFIG.limits.extractValidationRetries; attempt++) {
    const res = await llm.completeJson({ ...req, user });
    usage = addUsage(usage, res.usage);
    try {
      return { value: parse(JSON.parse(res.text)), usage, validationRetries: attempt, model: res.model };
    } catch (e) {
      lastError = e instanceof Error ? e.message : String(e);
      user = `${req.user}\n\nYour previous answer failed validation:\n${lastError.slice(0, 2000)}\nFix it.`;
    }
  }
  throw new ExtractionError(`Validation failed after retry: ${lastError.slice(0, 500)}`, usage);
}
