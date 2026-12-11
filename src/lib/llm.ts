import { z } from "zod";
import { CONFIG } from "../config";

export type LlmRequest = {
  model: string;
  system: string;
  user: string;
  schemaName: string;
  jsonSchema: Record<string, unknown>;
  cacheable?: string;
};

export type LlmUsage = { promptTokens: number; completionTokens: number; cachedTokens: number; costUsd: number | null; costNote?: string };

export const ZERO_USAGE: LlmUsage = { promptTokens: 0, completionTokens: 0, cachedTokens: 0, costUsd: 0 };

export const addCost = (a: LlmUsage, b: LlmUsage): Pick<LlmUsage, "costUsd" | "costNote"> => {
  if (a.costUsd !== null && b.costUsd !== null) return { costUsd: a.costUsd + b.costUsd };
  const costNote = a.costNote ?? b.costNote ?? "cost unknown";
  return { costUsd: null, costNote };
};

export const addUsage = (a: LlmUsage, b: LlmUsage): LlmUsage => ({
  promptTokens: a.promptTokens + b.promptTokens,
  completionTokens: a.completionTokens + b.completionTokens,
  cachedTokens: a.cachedTokens + b.cachedTokens,
  ...addCost(a, b),
});

export type LlmResult = { text: string; usage: LlmUsage };

export interface LlmClient {
  completeJson(req: LlmRequest): Promise<LlmResult>;
}

type FetchFn = typeof fetch;

const CompletionBodySchema = z.object({
  choices: z.array(z.object({ message: z.object({ content: z.string().optional() }).optional() })).optional(),
  usage: z
    .object({
      prompt_tokens: z.number().optional(),
      completion_tokens: z.number().optional(),
      cost: z.number().optional(),
      prompt_tokens_details: z.object({ cached_tokens: z.number().optional() }).optional(),
    })
    .optional(),
});
type CompletionBody = z.infer<typeof CompletionBodySchema>;

function costOf(model: string, promptTokens: number, completionTokens: number, reported?: number) {
  if (typeof reported === "number") return { costUsd: reported };
  const price = CONFIG.pricesUsdPerMillionTokens.get(model);
  if (!price) return { costUsd: null, costNote: `OpenRouter sent no usage.cost and the price list has no ${model}` };
  return { costUsd: (promptTokens * price.input + completionTokens * price.output) / 1_000_000 };
}

function readCompletion(body: CompletionBody, model: string) {
  const content = body.choices?.[0]?.message?.content;
  if (typeof content !== "string") return null;
  const u = body.usage ?? {};
  return {
    text: content,
    usage: {
      promptTokens: u.prompt_tokens ?? 0,
      completionTokens: u.completion_tokens ?? 0,
      cachedTokens: u.prompt_tokens_details?.cached_tokens ?? 0,
      ...costOf(model, u.prompt_tokens ?? 0, u.completion_tokens ?? 0, u.cost),
    },
  };
}

type ContentPart = { type: "text"; text: string; cache_control?: { type: "ephemeral" } };

export function userContent(req: Pick<LlmRequest, "user" | "cacheable">): string | ContentPart[] {
  const { user, cacheable } = req;
  if (!cacheable || !user.startsWith(cacheable)) return user;
  const rest = user.slice(cacheable.length);
  const parts: ContentPart[] = [{ type: "text", text: cacheable, cache_control: { type: "ephemeral" } }];
  return rest === "" ? parts : [...parts, { type: "text", text: rest }];
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export function openRouterClient(
  apiKey: string,
  fetchFn: FetchFn = fetch,
  baseUrl: string = CONFIG.openRouterBaseUrl,
): LlmClient {
  const { llmHttpRetries, llmRetryBaseMs, llmTimeoutMs, maxOutputTokens } = CONFIG.limits;
  return {
    async completeJson(req) {
      let lastError = "";
      for (let attempt = 0; attempt <= llmHttpRetries; attempt++) {
        if (attempt > 0) await sleep(llmRetryBaseMs * 2 ** (attempt - 1));
        const res = await fetchFn(`${baseUrl}/chat/completions`, {
          method: "POST",
          signal: AbortSignal.timeout(llmTimeoutMs),
          headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
          body: JSON.stringify({
            model: req.model,
            max_tokens: maxOutputTokens,
            temperature: 0,
            messages: [
              { role: "system", content: req.system },
              { role: "user", content: userContent(req) },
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
          const body = CompletionBodySchema.safeParse(await res.json());
          const completion = body.success ? readCompletion(body.data, req.model) : null;
          if (completion) return completion;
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
