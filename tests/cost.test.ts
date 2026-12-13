import { describe, expect, it } from "vitest";
import { addUsage, openRouterClient, ZERO_USAGE } from "../src/lib/llm";
import { budgetIssue } from "../src/lib/budget";
import { fakeFetch } from "./support";

const req = { model: "openai/gpt-4o", system: "s", user: "u", schemaName: "n", jsonSchema: { type: "object" } };

const clientFor = (model: string, usage: Record<string, unknown>) => {
  const fetchFn = fakeFetch(async () =>
    new Response(JSON.stringify({ choices: [{ message: { content: "{}" } }], usage }), { status: 200 }));
  return openRouterClient("k", fetchFn).completeJson({ ...req, model });
};

describe("run cost", () => {
  it("uses usage.cost from OpenRouter when present", async () => {
    const r = await clientFor("openai/gpt-4o", { prompt_tokens: 10_676, completion_tokens: 150, cost: 0.0321 });
    expect(r.usage.costUsd).toBe(0.0321);
  });

  it("computes cost from the price list when usage.cost is missing", async () => {
    const r = await clientFor("openai/gpt-4o", { prompt_tokens: 10_676, completion_tokens: 150 });
    expect(r.usage.costUsd).toBeCloseTo(10_676 * 2.5e-6 + 150 * 10e-6, 6);
    expect(r.usage.costUsd).toBeGreaterThan(0);
  });

  it("prices from the list when usage.cost is 0 and tokens are above 0", async () => {
    const r = await clientFor("openai/gpt-4o-mini", { prompt_tokens: 1_203, completion_tokens: 100, cost: 0 });
    expect(r.usage.costUsd).toBeCloseTo(1_203 * 0.15e-6 + 100 * 0.6e-6, 9);
  });

  it("prices cached input tokens at the cached input price", async () => {
    const usage = { prompt_tokens: 11_220, completion_tokens: 500, cost: 0, prompt_tokens_details: { cached_tokens: 11_008 } };
    const r = await clientFor("openai/gpt-4o", usage);
    expect(r.usage.costUsd).toBeCloseTo(212 * 2.5e-6 + 11_008 * 1.25e-6 + 500 * 10e-6, 9);
  });

  it("keeps a reported cost of 0 when no tokens were used", async () => {
    const r = await clientFor("openai/gpt-4o", { prompt_tokens: 0, completion_tokens: 0, cost: 0 });
    expect(r.usage.costUsd).toBe(0);
  });

  it("stores null with a reason for an unknown model without usage.cost", async () => {
    const r = await clientFor("acme/unknown", { prompt_tokens: 100, completion_tokens: 10 });
    expect(r.usage.costUsd).toBeNull();
    expect(r.usage.costNote).toContain("acme/unknown");
  });

  it("keeps the total null when one call has an unknown cost", () => {
    const known = { ...ZERO_USAGE, costUsd: 0.5 };
    const unknown = { ...ZERO_USAGE, costUsd: null, costNote: "no price for acme/unknown" };
    const sum = addUsage(known, unknown);
    expect(sum.costUsd).toBeNull();
    expect(sum.costNote).toBe("no price for acme/unknown");
  });

  it("does not raise a cost budget issue for a null cost", () => {
    expect(budgetIssue({ ...ZERO_USAGE, costUsd: null, costNote: "x" })).toBeNull();
  });
});
