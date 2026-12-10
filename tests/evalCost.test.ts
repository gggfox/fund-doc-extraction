import { describe, expect, it } from "vitest";
import { buildReport, formatEvalCost } from "../src/lib/evalReport";
import { evalCase, type CaseResult } from "../src/lib/evalRun";
import { loadGoldenCases } from "../src/lib/goldenLoad";

const first = loadGoldenCases("fixtures/eval")[0];

async function result(costUsd: number | null): Promise<CaseResult> {
  if (!first) throw new Error("no golden case");
  const r = await evalCase(first);
  return { ...r, usage: { ...r.usage, costUsd } };
}

describe("eval cost", () => {
  it("keeps an unknown case cost as null, not 0", async () => {
    const report = buildReport([await result(null)]);
    expect(report.cases[0]?.costUsd).toBeNull();
    expect(report.costUsd).toBeNull();
    expect(report.costUnknownCases).toBe(1);
  });

  it("sums known costs and counts unknown cases", async () => {
    const report = buildReport([await result(0.25), await result(null), await result(0.5)]);
    expect(report.costUsd).toBeCloseTo(0.75);
    expect(report.costUnknownCases).toBe(1);
  });

  it("keeps a real zero cost as 0", async () => {
    const report = buildReport([await result(0)]);
    expect(report.costUsd).toBe(0);
    expect(report.costUnknownCases).toBe(0);
  });

  it("formats unknown, partial and full cost", () => {
    expect(formatEvalCost(null, 2, "unknown")).toBe("unknown");
    expect(formatEvalCost(0.5, 1, "unknown")).toBe("$0.5000+ (1 unknown)");
    expect(formatEvalCost(0, 0, "unknown")).toBe("$0.0000");
  });
});
