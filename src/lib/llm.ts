import { z } from "zod";
import { CONFIG } from "../config";

export type LlmRequest = {
  model: string;
  system: string;
  user: string;
  schemaName: string;
  jsonSchema: Record<string, unknown>;
  cacheable?: string;
  fallbacks?: readonly string[];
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

export type LlmResult = { text: string; usage: LlmUsage; model: string };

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

type CostInput = { promptTokens: number; completionTokens: number; cachedTokens: number; reported: number | undefined };

function costOf(model: string, { promptTokens, completionTokens, cachedTokens, reported }: CostInput) {
  if (typeof reported === "number" && (reported > 0 || promptTokens + completionTokens === 0)) return { costUsd: reported };
  const price = CONFIG.pricesUsdPerMillionTokens.get(model);
  if (!price) return { costUsd: null, costNote: `OpenRouter sent no positive usage.cost and the price list has no ${model}` };
  const cached = Math.min(cachedTokens, promptTokens);
  const cachedPrice = price.cachedInput ?? price.input;
  return { costUsd: ((promptTokens - cached) * price.input + cached * cachedPrice + completionTokens * price.output) / 1_000_000 };
}

function readCompletion(body: CompletionBody, model: string) {
  const content = body.choices?.[0]?.message?.content;
  if (typeof content !== "string") return null;
  const u = body.usage ?? {};
  const cachedTokens = u.prompt_tokens_details?.cached_tokens ?? 0;
  return {
    text: content,
    usage: {
      promptTokens: u.prompt_tokens ?? 0,
      completionTokens: u.completion_tokens ?? 0,
      cachedTokens,
      ...costOf(model, { promptTokens: u.prompt_tokens ?? 0, completionTokens: u.completion_tokens ?? 0, cachedTokens, reported: u.cost }),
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

export class LlmChainError extends Error {
  constructor(readonly failures: readonly { model: string; reason: string }[]) {
    super(`OpenRouter request failed for ${failures.length} model(s): ${failures.map((f) => `${f.model}: ${f.reason}`).join("; ")}`);
    this.name = "LlmChainError";
  }
}

export function modelChain(req: Pick<LlmRequest, "model" | "fallbacks">): string[] {
  const chain = [req.model, ...(req.fallbacks ?? []).filter((m) => m !== req.model)];
  return [...new Set(chain)].slice(0, CONFIG.limits.maxModelChain);
}

const FAIL_FAST_STATUS = new Set([400, 401, 402, 403]);

type Attempt = { ok: true; result: LlmResult } | { ok: false; reason: string; fatal: boolean };

function requestBody(req: LlmRequest, model: string): string {
  return JSON.stringify({
    model,
    max_tokens: CONFIG.limits.maxOutputTokens,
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
  });
}

type Endpoint = { fetchFn: FetchFn; url: string; apiKey: string };

async function attemptModel({ fetchFn, url, apiKey }: Endpoint, req: LlmRequest, model: string): Promise<Attempt> {
  let res: Response;
  try {
    res = await fetchFn(url, {
      method: "POST",
      signal: AbortSignal.timeout(CONFIG.limits.llmTimeoutMs),
      headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
      body: requestBody(req, model),
    });
  } catch (e) {
    return { ok: false, reason: e instanceof Error ? `${e.name}: ${e.message}` : String(e), fatal: false };
  }
  if (!res.ok) return { ok: false, reason: `HTTP ${res.status}`, fatal: FAIL_FAST_STATUS.has(res.status) };
  const body = CompletionBodySchema.safeParse(await res.json().catch(() => null));
  const completion = body.success ? readCompletion(body.data, model) : null;
  if (!completion) return { ok: false, reason: "empty response", fatal: false };
  return { ok: true, result: { ...completion, model } };
}

export function openRouterClient(
  apiKey: string,
  fetchFn: FetchFn = fetch,
  baseUrl: string = CONFIG.openRouterBaseUrl,
): LlmClient {
  const endpoint: Endpoint = { fetchFn, url: `${baseUrl}/chat/completions`, apiKey };
  return {
    async completeJson(req) {
      const failures: { model: string; reason: string }[] = [];
      for (const model of modelChain(req)) {
        const attempt = await attemptModel(endpoint, req, model);
        if (attempt.ok) return attempt.result;
        failures.push({ model, reason: attempt.reason });
        if (attempt.fatal) break;
      }
      throw new LlmChainError(failures);
    },
  };
}
