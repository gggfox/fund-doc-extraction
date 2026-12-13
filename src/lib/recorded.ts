import type { LlmClient, LlmRequest } from "./llm";

export function recordedLlm(
  handlers: Record<string, (req: LlmRequest) => unknown>,
): LlmClient & { calls: LlmRequest[] } {
  const calls: LlmRequest[] = [];
  return {
    calls,
    async completeJson(req) {
      calls.push(req);
      const h = handlers[req.schemaName];
      if (!h) throw new Error(`No recorded response for ${req.schemaName}`);
      const out = h(req);
      const text = typeof out === "string" ? out : JSON.stringify(out);
      return { text, model: req.model, usage: { promptTokens: 100, completionTokens: 50, cachedTokens: 10, costUsd: 0.001 } };
    },
  };
}
