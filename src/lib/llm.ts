import { CONFIG } from "../config";

export type LlmRequest = {
  model: string;
  system: string;
  user: string;
  schemaName: string;
  jsonSchema: Record<string, unknown>;
};

export interface LlmClient {
  completeJson(req: LlmRequest): Promise<string>;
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
          }),
        });
        if (res.ok) {
          const body = (await res.json()) as {
            choices?: { message?: { content?: string } }[];
          };
          const content = body.choices?.[0]?.message?.content;
          if (typeof content === "string") return content;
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
