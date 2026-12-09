import { describe, expect, it } from "vitest";
import { CONFIG } from "../src/config";
import { findOpenRouterModel, fromWire, resolveModelSettings, toWire } from "../src/lib/modelConfig";
import { classifyStage, extractStage } from "../src/lib/stages/logic";
import { ZERO_USAGE } from "../src/lib/llm";
import { recordedLlm } from "../src/lib/recorded";

const list = {
  data: [
    { id: "typesafe/jev-router", context_length: 1_000_000, name: "JEV" },
    { id: "openai/gpt-4o", context_length: 128_000 },
    { id: "vendor/none", context_length: null },
  ],
};

describe("model config", () => {
  it("uses the defaults when no row exists", () => {
    const s = resolveModelSettings([]);
    expect(s.models).toEqual(CONFIG.models);
    expect(s.contextTokens.get("openai/gpt-4o")).toBe(128_000);
  });

  it("sends the settings between Convex functions as plain JSON", () => {
    const s = resolveModelSettings([{ step: "classify", model: "typesafe/jev-router", contextTokens: 1_000_000 }]);
    const wire = toWire(s);
    expect(JSON.parse(JSON.stringify(wire))).toEqual(wire);
    expect(fromWire(wire)).toEqual(s);
  });

  it("applies a row and keeps its context limit", () => {
    const s = resolveModelSettings([{ step: "classify", model: "typesafe/jev-router", contextTokens: 1_000_000 }]);
    expect(s.models).toEqual({ classify: "typesafe/jev-router", extract: CONFIG.models.extract });
    expect(s.contextTokens.get("typesafe/jev-router")).toBe(1_000_000);
  });

  it("fails fast on an unknown step, an empty id, a bad id or a duplicate step", () => {
    expect(() => resolveModelSettings([{ step: "verify", model: "a/b", contextTokens: 1 }])).toThrow();
    expect(() => resolveModelSettings([{ step: "classify", model: "", contextTokens: 1 }])).toThrow();
    expect(() => resolveModelSettings([{ step: "classify", model: "no-vendor", contextTokens: 1 }])).toThrow();
    const row = { step: "classify", model: "a/b", contextTokens: 1 };
    expect(() => resolveModelSettings([row, row])).toThrow(/two rows/);
    expect(() => resolveModelSettings([row, row, row])).toThrow(/more rows/);
  });

  it("finds a model in the OpenRouter list and rejects a bad one", () => {
    expect(findOpenRouterModel(list, "typesafe/jev-router")).toEqual({ id: "typesafe/jev-router", contextTokens: 1_000_000 });
    expect(() => findOpenRouterModel(list, "x/missing")).toThrow(/not in the OpenRouter/);
    expect(() => findOpenRouterModel(list, "vendor/none")).toThrow(/no context limit/);
    expect(() => findOpenRouterModel({ data: "x" }, "a/b")).toThrow();
  });

  it("sends the configured model and uses its context limit", async () => {
    const settings = resolveModelSettings([
      { step: "classify", model: "typesafe/jev-router", contextTokens: 1_000_000 },
      { step: "extract", model: "vendor/other", contextTokens: 50_000 },
    ]);
    const llm = recordedLlm({ classification: () => ({ doc_type: "w9", confidence: 1 }), w9: () => ({}) });
    await classifyStage([{ page: 1, text: "x" }], llm, { used: ZERO_USAGE, settings });
    expect(llm.calls.map((c) => c.model)).toEqual(["typesafe/jev-router"]);
    const big = await extractStage("x".repeat(400_000), "w9", llm, { used: ZERO_USAGE, settings });
    expect(big.ok).toBe(false);
    expect(llm.calls).toHaveLength(1);
  });
});
