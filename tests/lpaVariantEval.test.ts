import { describe, expect, it } from "vitest";
import { CONFIG } from "../src/config";
import { ALL_VARIANTS } from "../src/lib/lpaVariant";
import { buildVariantConfusion, variantAccuracy, variantCount, VARIANT_CELLS } from "../src/lib/evalVariant";
import { buildReport, gateReport } from "../src/lib/evalReport";
import { evalGolden, type CaseResult } from "../src/lib/evalRun";
import { loadGoldenCases } from "../src/lib/goldenLoad";

async function goldenResults(): Promise<CaseResult[]> {
  return (await Promise.all(loadGoldenCases("fixtures/eval").map((c) => evalGolden(c)))).flatMap((g) => g.results);
}

describe("variant confusion matrix", () => {
  it("returns every pair and no accuracy when empty", () => {
    const cells = buildVariantConfusion([]);
    expect(cells).toHaveLength(VARIANT_CELLS);
    expect(VARIANT_CELLS).toBe(ALL_VARIANTS.length ** 2);
    expect(variantAccuracy(cells)).toBeNull();
  });

  it("counts pairs and computes accuracy", () => {
    const cells = buildVariantConfusion([
      { expected: "form_a", predicted: "form_a" },
      { expected: "form_b", predicted: "unknown" },
    ]);
    expect(variantCount(cells, "form_b", "unknown")).toBe(1);
    expect(variantAccuracy(cells)).toBe(0.5);
  });
});

describe("variant report from the golden cases", () => {
  it("detects every variant and unknown correctly", async () => {
    const { variants } = buildReport(await goldenResults());
    expect(variantAccuracy(variants.confusion)).toBe(1);
    for (const v of ALL_VARIANTS) expect(variantCount(variants.confusion, v, v)).toBe(1);
  });

  it("gives the accuracy of the fields for each variant", async () => {
    const { variants } = buildReport(await goldenResults());
    expect(variants.perVariant.map((r) => r.variant)).toEqual([...ALL_VARIANTS]);
    for (const row of variants.perVariant) expect(row.cases).toBe(1);
  });

  it("fails the gate when a variant is detected wrong", async () => {
    const results = (await goldenResults()).map((r) => (r.expectedVariant === "form_a" ? { ...r, predictedVariant: "unknown" as const } : r));
    expect(gateReport(buildReport(results), null)).toContain(`variant: accuracy 0.8 < ${CONFIG.thresholds.evalMinVariantAccuracy}`);
  });
});
