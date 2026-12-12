import { describe, expect, it } from "vitest";
import { buildConfusion, classifyStats, classifyWideFields, cellKind, confusionAccuracy, confusionCount, CONFUSION_CELLS } from "../src/lib/evalConfusion";
import { CONFIG } from "../src/config";
import { buildReport, gateReport } from "../src/lib/evalReport";
import { evalGolden } from "../src/lib/evalRun";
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
    const results = (await Promise.all(loadGoldenCases("fixtures/eval").map((c) => evalGolden(c)))).flatMap((g) => g.results);
    const { confusion } = buildReport(results);
    expect(confusionCount(confusion, "w9", "w9")).toBe(6);
    expect(confusionCount(confusion, "lpa", "lpa")).toBe(10);
    expect(confusionCount(confusion, "other", "other")).toBe(4);
    expect(confusionAccuracy(confusion)).toBe(1);
  });

  it("counts the low-confidence documents in the golden cases", async () => {
    const results = (await Promise.all(loadGoldenCases("fixtures/eval").map((c) => evalGolden(c)))).flatMap((g) => g.results);
    expect(buildReport(results).classify).toEqual({ documents: 20, lowConfidence: 1, lowConfidenceRate: 1 / 20 });
  });

  it("skips a case that has no expected type", () => {
    const { confusion } = buildReport([]);
    expect(confusionAccuracy(confusion)).toBeNull();
  });
});

describe("classify metrics with known inputs", () => {
  const pairs = [
    { expected: "w9", predicted: "w9" },
    { expected: "w9", predicted: "w9" },
    { expected: "w9", predicted: "lpa" },
    { expected: "lpa", predicted: "lpa" },
    { expected: "lpa", predicted: "other" },
    { expected: "other", predicted: "other" },
  ] as const;

  it("gives the known counts and accuracy", () => {
    const cells = buildConfusion([...pairs]);
    expect(confusionCount(cells, "w9", "w9")).toBe(2);
    expect(confusionCount(cells, "w9", "lpa")).toBe(1);
    expect(confusionCount(cells, "lpa", "other")).toBe(1);
    expect(cells.reduce((n, c) => n + c.count, 0)).toBe(6);
    expect(confusionAccuracy(cells)).toBe(4 / 6);
  });

  it("gives the known low-confidence rate", () => {
    const stats = classifyStats([{ lowConfidence: true }, { lowConfidence: false }, { lowConfidence: false }, { lowConfidence: true }]);
    expect(stats).toEqual({ documents: 4, lowConfidence: 2, lowConfidenceRate: 0.5 });
    expect(classifyStats([]).lowConfidenceRate).toBeNull();
  });

  it("fails the gate below the accuracy limit and passes at it", () => {
    const base = buildReport([]);
    const wrong = { ...base, confusion: buildConfusion([...pairs]) };
    expect(gateReport(wrong, null)).toEqual([`classify: accuracy ${4 / 6} < ${CONFIG.thresholds.evalMinClassifyAccuracy}`]);
    const right = { ...base, confusion: buildConfusion(pairs.map((p) => ({ expected: p.expected, predicted: p.expected }))) };
    expect(gateReport(right, null)).toEqual([]);
  });

  it("fails the gate for one wrong class in twenty documents", () => {
    const right = Array.from({ length: 19 }, () => ({ expected: "w9", predicted: "w9" }) as const);
    const report = { ...buildReport([]), confusion: buildConfusion([...right, { expected: "w9", predicted: "lpa" }]) };
    expect(gateReport(report, null)).toEqual([`classify: accuracy 0.95 < 1`]);
  });

  it("names the classify fields of the wide event", () => {
    expect(classifyWideFields({ doc_type: "w9", confidence: 0.5 }, ["low_classify_confidence"])).toEqual({ doc_type: "w9", confidence: 0.5, low_confidence: true });
    expect(classifyWideFields(null, [])).toEqual({ doc_type: null, confidence: null, low_confidence: false });
  });
});
