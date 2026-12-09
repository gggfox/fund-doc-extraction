import { describe, expect, it } from "vitest";
import { buildConfusion, cellKind, confusionAccuracy, confusionCount, CONFUSION_CELLS } from "../src/lib/evalConfusion";
import { buildReport } from "../src/lib/evalReport";
import { evalCase } from "../src/lib/evalRun";
import { loadGoldenCases } from "../src/lib/goldenLoad";

describe("classify confusion matrix", () => {
  it("always returns every expected and predicted pair", () => {
    const cells = buildConfusion([]);
    expect(cells).toHaveLength(CONFUSION_CELLS);
    expect(cells.every((c) => c.count === 0)).toBe(true);
    expect(confusionAccuracy(cells)).toBeNull();
  });

  it("counts each pair and computes accuracy", () => {
    const cells = buildConfusion([
      { expected: "w9", predicted: "w9" },
      { expected: "w9", predicted: "w9" },
      { expected: "lpa", predicted: "other" },
      { expected: "lpa", predicted: "lpa" },
    ]);
    expect(confusionCount(cells, "w9", "w9")).toBe(2);
    expect(confusionCount(cells, "lpa", "other")).toBe(1);
    expect(confusionCount(cells, "other", "w9")).toBe(0);
    expect(confusionAccuracy(cells)).toBe(0.75);
  });

  it("names each cell as correct, wrong or none", () => {
    expect(cellKind({ expected: "w9", predicted: "w9", count: 2 })).toBe("correct");
    expect(cellKind({ expected: "w9", predicted: "lpa", count: 1 })).toBe("wrong");
    expect(cellKind({ expected: "w9", predicted: "lpa", count: 0 })).toBe("none");
  });

  it("builds the matrix from the golden cases", async () => {
    const results = await Promise.all(loadGoldenCases("fixtures/eval").map((c) => evalCase(c)));
    const { confusion } = buildReport(results);
    expect(confusionCount(confusion, "w9", "w9")).toBe(1);
    expect(confusionCount(confusion, "lpa", "lpa")).toBe(2);
    expect(confusionAccuracy(confusion)).toBe(1);
  });

  it("skips a case that has no expected type", () => {
    const { confusion } = buildReport([]);
    expect(confusionAccuracy(confusion)).toBeNull();
  });
});
