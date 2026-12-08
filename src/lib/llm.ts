import { CONFIG } from "../config";

export type LlmRequest = {
  model: string;
  system: string;
  user: string;
  schemaName: string;
  jsonSchema: Record<string, unknown>;
};

export type LlmUsage = { promptTokens: number; completionTokens: number; cachedTokens: number; costUsd: number };

export const ZERO_USAGE: LlmUsage = { promptTokens: 0, completionTokens: 0, cachedTokens: 0, costUsd: 0 };

export const addUsage = (a: LlmUsage, b: LlmUsage): LlmUsage => ({
  promptTokens: a.promptTokens + b.promptTokens,
  completionTokens: a.completionTokens + b.completionTokens,
  cachedTokens: a.cachedTokens + b.cachedTokens,
  costUsd: a.costUsd + b.costUsd,
});

export type LlmResult = { text: string; usage: LlmUsage };

export interface LlmClient {
  completeJson(req: LlmRequest): Promise<LlmResult>;
}

type FetchFn = typeof fetch;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export function openRouterClient(apiKey: string, fetchFn: FetchFn = fetch): LlmClient {
  const { llmHttpRetries, llmRetryBaseMs, llmTimeoutMs, maxOutputTokens } = CONFIG.limits;
  return {
    async completeJson(req) {
      let lastError = "";
      for (let attempt = 0; attempt <= llmHttpRetries; attempt++) {
        if (attempt > 0) await sleep(llmRetryBaseMs * 2 ** (attempt - 1));
        const res = await fetchFn(`${CONFIG.openRouterBaseUrl}/chat/completions`, {
          method: "POST",
          signal: AbortSignal.timeout(llmTimeoutMs),
          headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
          body: JSON.stringify({
            model: req.model,
            max_tokens: maxOutputTokens,
            temperature: 0,
            messages: [
              { role: "system", content: req.system },
              { role: "user", content: req.user },
            ],
            response_format: {
              type: "json_schema",
              json_schema: { name: req.schemaName, strict: true, schema: req.jsonSchema },
            },
            provider: { require_parameters: true },
            usage: { include: true },
          }),
        });
        if (res.ok) {
          const body = (await res.json()) as {
            choices?: { message?: { content?: string } }[];
            usage?: {
              prompt_tokens?: number;
              completion_tokens?: number;
              cost?: number;
              prompt_tokens_details?: { cached_tokens?: number };
            };
          };
          const content = body.choices?.[0]?.message?.content;
          if (typeof content === "string") {
            const u = body.usage ?? {};
            return {
              text: content,
              usage: {
                promptTokens: u.prompt_tokens ?? 0,
                completionTokens: u.completion_tokens ?? 0,
                cachedTokens: u.prompt_tokens_details?.cached_tokens ?? 0,
                costUsd: u.cost ?? 0,
              },
            };
          }
          lastError = "empty response";
          continue;
        }
        lastError = `HTTP ${res.status}`;
        if (res.status !== 429 && res.status < 500) break;
      }
      throw new Error(`OpenRouter request failed: ${lastError}`);
    },
  };
}
