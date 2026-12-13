import { describe, expect, it } from "vitest";
import { CONFIG } from "../src/config";
import { formatPrice, reviewDraft, type ModelDraft } from "../src/lib/modelForm";

const current: ModelDraft = { classify: "openai/gpt-4o-mini", extract: "openai/gpt-4o", verify: CONFIG.crossCheck.model };

describe("model form review", () => {
  it("lists no change when the draft equals the current models", () => {
    expect(reviewDraft(current, current)).toEqual({ changes: [], errors: {} });
  });

  it("lists a change with its price when the price is known", () => {
    const r = reviewDraft(current, { ...current, extract: " openai/gpt-4o-mini " });
    expect(r.changes).toEqual([{ step: "extract", from: "openai/gpt-4o", to: "openai/gpt-4o-mini", price: { input: 0.15, cachedInput: 0.075, output: 0.6 } }]);
  });

  it("gives no price for a model without a known price", () => {
    const r = reviewDraft(current, { ...current, verify: "vendor/new-model" });
    expect(r.changes[0]?.price).toBeNull();
    expect(formatPrice(null, "Unknown")).toBe("Unknown");
    expect(formatPrice({ input: 2.5, output: 10 }, "Unknown")).toBe("$2.5 in / $10 out");
  });

  it("reports an invalid id for its step and keeps the valid changes", () => {
    const r = reviewDraft(current, { classify: "no-vendor", extract: "", verify: "vendor/ok" });
    expect(Object.keys(r.errors).sort()).toEqual(["classify", "extract"]);
    expect(r.changes.map((c) => c.step)).toEqual(["verify"]);
  });
});
