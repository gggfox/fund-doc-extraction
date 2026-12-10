import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { buildConfusion } from "../src/lib/evalConfusion";
import { buildOverview, fieldViews, type OverviewRun } from "../src/lib/evalOverview";
import type { FieldRow } from "../src/lib/evalReport";
import { formatPercent } from "../src/lib/percent";
import { ConfusionMatrix } from "../src/ui/evals/ConfusionMatrix";
import { EmptyState } from "../src/ui/evals/EvalsPage";
import { FieldsPanel } from "../src/ui/evals/FieldsPanel";
import { TrendPanel } from "../src/ui/evals/TrendPanel";

const field = (path: string, predicted: number, correct: number): FieldRow => ({
  path,
  labels: 4,
  expected: 4,
  predicted,
  correct,
  abstainOk: 0,
  pageChecked: 0,
  pageCorrect: 0,
  precision: predicted === 0 ? null : correct / predicted,
  recall: correct / 4,
  accuracy: correct / 4,
  pageAccuracy: null,
});

function run(id: string, startedAt: number, precision: number | null): OverviewRun {
  const total = { ...field("total", 4, 4), precision };
  return {
    _id: id,
    startedAt,
    gitSha: "abcdef1234567",
    layer: "ci",
    mode: "recorded",
    promptVersion: "p1",
    schemaVersions: { w9: 1 },
    perField: [field("b", 4, 4), field("a", 4, 3)],
    total,
    costUsd: 0.01,
    costUnknownCases: 0,
    avgLatencyMs: 120,
    maxLatencyMs: 300,
    gate: { passed: true, problems: [] },
    confusion: buildConfusion([
      { expected: "w9", predicted: "w9" },
      { expected: "lpa", predicted: "other" },
    ]),
  };
}

describe("eval overview", () => {
  it("puts fields with wrong values first", () => {
    const views = fieldViews([field("b", 4, 4), field("a", 4, 3), field("c", 4, 1)]);
    expect(views.map((v) => [v.path, v.wrong])).toEqual([["c", 3], ["a", 1], ["b", 0]]);
  });

  it("never reports a negative wrong count", () => {
    expect(fieldViews([field("x", 0, 0)])[0]?.wrong).toBe(0);
  });

  it("limits the trend, orders it oldest first and finds the previous precision", () => {
    const rows = [run("r3", 3, 0.5), run("r2", 2, 0.9), run("r1", 1, 1)];
    const [latest] = rows;
    if (!latest) throw new Error("no rows");
    const o = buildOverview(latest, rows, 2);
    expect(o.trend.map((p) => p.runId)).toEqual(["r2", "r3"]);
    expect(o.previousPrecision).toBe(0.9);
    expect(o.confusion?.accuracy).toBe(0.5);
  });

  it("has no previous run for the first run and no matrix for an old run", () => {
    const first = { ...run("r1", 1, 1), confusion: undefined };
    const o = buildOverview(first, [first], 12);
    expect(o.previousPrecision).toBeNull();
    expect(o.confusion).toBeNull();
  });

  it("formats percentages", () => {
    expect(formatPercent(0.8333, "n/a")).toBe("83.3%");
    expect(formatPercent(1, "n/a")).toBe("100%");
    expect(formatPercent(null, "n/a")).toBe("n/a");
  });
});

describe("evals page parts", () => {
  const rows = [run("r2", 2, 0.5), run("r1", 1, 1)];
  const [latest] = rows;
  if (!latest) throw new Error("no rows");
  const o = buildOverview(latest, rows, 12);

  it("renders the matrix as a table with text in each cell", () => {
    const html = renderToStaticMarkup(<ConfusionMatrix confusion={o.confusion} />);
    expect(html).toContain('scope="row"');
    expect(html).toContain("Expected: LPA");
    expect(html).toContain("Predicted: Other");
    expect(html).toContain("Correct");
    expect(html).toContain("Wrong");
    expect(html.match(/<td/g)).toHaveLength(9);
  });

  it("explains a run without classify counts", () => {
    expect(renderToStaticMarkup(<ConfusionMatrix confusion={null} />)).toContain("no classify counts");
  });

  it("renders a wrong-value pill with text", () => {
    expect(renderToStaticMarkup(<FieldsPanel fields={o.fields} />)).toContain("1 wrong");
  });

  it("renders the trend and the empty state", () => {
    expect(renderToStaticMarkup(<TrendPanel trend={o.trend} />)).toContain("100%");
    expect(renderToStaticMarkup(<TrendPanel trend={o.trend.slice(0, 1)} />)).toContain("Only one run");
    expect(renderToStaticMarkup(<EmptyState />)).toContain("No eval run yet");
  });
});
