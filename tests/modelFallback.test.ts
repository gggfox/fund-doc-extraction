import { describe, expect, it } from "vitest";
import { z } from "zod";
import { CONFIG } from "../src/config";
import { openRouterClient, ZERO_USAGE } from "../src/lib/llm";
import { DEFAULT_MODEL_SETTINGS, MODEL_STEPS, resolveModelSettings } from "../src/lib/modelConfig";
import { crossCheckStage } from "../src/lib/stages/logic";
import { bodyJson, fakeFetch, w9Golden } from "./support";
import { configuredModelIds, unlistedIds } from "../scripts/check-model-ids";

const golden = w9Golden();
const ModelBody = z.object({ model: z.string() });
const req = { model: "a/one", fallbacks: ["b/two", "c/three"], system: "s", user: "u", schemaName: "n", jsonSchema: { type: "object" } };
const okBody = (content: unknown, usage: Record<string, unknown> = {}) =>
  new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(content) } }], usage }), { status: 200 });

type Reply = number | "throw" | "ok";

function stub(replies: Record<string, Reply>, content: unknown = {}) {
  const calls: string[] = [];
  const fetchFn = fakeFetch(async (_url, init) => {
    const { model } = ModelBody.parse(bodyJson(init));
    calls.push(model);
    const reply = replies[model] ?? "ok";
    if (reply === "throw") throw new TypeError("fetch failed");
    if (reply === "ok") return okBody(content, { prompt_tokens: 1_000_000, completion_tokens: 0 });
    return new Response("", { status: reply });
  });
  return { calls, fetchFn };
}

const verifyInput = () => {
  const doc = golden.llm.w9;
  if (typeof doc !== "object" || doc === null || Array.isArray(doc)) throw new Error("golden w9 is not an object");
  return { docType: "w9" as const, doc: Object.fromEntries(Object.entries(doc)), context: "Document text" };
};

describe("crossCheckStage when the verify model is gone", () => {
  it("succeeds on a fallback model when the primary returns 404", async () => {
    const primary = DEFAULT_MODEL_SETTINGS.models.verify;
    const { calls, fetchFn } = stub({ [primary]: 404 }, golden.llm.w9);
    const out = await crossCheckStage(verifyInput(), openRouterClient("k", fetchFn), { used: ZERO_USAGE });
    expect(calls[0]).toBe(primary);
    expect(calls).toHaveLength(2);
    expect(out.crossCheck?.model).toBe(calls[1]);
    expect(out.crossCheck?.model).not.toBe(primary);
  });
});

describe("openRouterClient model chain", () => {
  it("records the served model and prices the call with its price", async () => {
    const { fetchFn } = stub({ "openai/gpt-4o": 404 });
    const r = await openRouterClient("k", fetchFn).completeJson({ ...req, model: "openai/gpt-4o", fallbacks: ["openai/gpt-4o-mini"] });
    expect(r.model).toBe("openai/gpt-4o-mini");
    expect(r.usage.costUsd).toBeCloseTo(0.15, 6);
  });

  it.each<[string, Reply]>([
    ["429", 429],
    ["500", 500],
    ["503", 503],
    ["408 timeout", 408],
    ["network error", "throw"],
  ])("falls back on %s", async (_name, reply) => {
    const { calls, fetchFn } = stub({ "a/one": reply });
    const r = await openRouterClient("k", fetchFn).completeJson(req);
    expect(r.model).toBe("b/two");
    expect(calls).toEqual(["a/one", "b/two"]);
  });

  it.each([400, 401, 402, 403])("fails fast on HTTP %i", async (status) => {
    const { calls, fetchFn } = stub({ "a/one": status });
    await expect(openRouterClient("k", fetchFn).completeJson(req)).rejects.toThrow(`a/one: HTTP ${status}`);
    expect(calls).toEqual(["a/one"]);
  });

  it("throws one error that names each model when all fail, with one attempt per model", async () => {
    const { calls, fetchFn } = stub({ "a/one": 404, "b/two": 503, "c/three": "throw" });
    await expect(openRouterClient("k", fetchFn).completeJson(req)).rejects.toThrow(
      "OpenRouter request failed for 3 model(s): a/one: HTTP 404; b/two: HTTP 503; c/three: TypeError: fetch failed",
    );
    expect(calls).toEqual(["a/one", "b/two", "c/three"]);
  });

  it("caps the chain at maxModelChain", async () => {
    const many = Array.from({ length: 10 }, (_, i) => `x/m${i}`);
    const { calls, fetchFn } = stub(Object.fromEntries(["a/one", ...many].map((m) => [m, 503])));
    await expect(openRouterClient("k", fetchFn).completeJson({ ...req, fallbacks: many })).rejects.toThrow();
    expect(calls).toHaveLength(CONFIG.limits.maxModelChain);
  });
});

describe("model chains", () => {
  it("gives each step a primary and at least two fallbacks with a price and a context window", () => {
    for (const step of MODEL_STEPS) {
      const chain = [CONFIG.models[step], ...CONFIG.modelFallbacks[step]];
      expect(new Set(chain).size).toBeGreaterThanOrEqual(3);
      expect(chain.length).toBeLessThanOrEqual(CONFIG.limits.maxModelChain);
      for (const model of chain) {
        expect(CONFIG.pricesUsdPerMillionTokens.has(model), model).toBe(true);
        expect(CONFIG.contextTokens.has(model), model).toBe(true);
      }
    }
  });

  it("keeps the fallbacks when an override replaces the primary", async () => {
    const settings = resolveModelSettings([{ step: "verify", model: "vendor/override", contextTokens: 1_000_000 }]);
    const { calls, fetchFn } = stub({ "vendor/override": 404 }, golden.llm.w9);
    const out = await crossCheckStage(verifyInput(), openRouterClient("k", fetchFn), { used: ZERO_USAGE, settings });
    expect(calls).toEqual(["vendor/override", CONFIG.modelFallbacks.verify[0]]);
    expect(out.crossCheck?.model).toBe(CONFIG.modelFallbacks.verify[0]);
  });
});

describe("check-model-ids", () => {
  it("lists the configured ids that the OpenRouter payload does not have", () => {
    const ids = configuredModelIds();
    expect(ids).toContain(CONFIG.models.verify);
    expect(unlistedIds({ data: ids.slice(1).map((id) => ({ id })) }, ids)).toEqual([ids[0]]);
    expect(unlistedIds({ data: ids.map((id) => ({ id })) }, ids)).toEqual([]);
  });
});
