import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { buildConfusion } from "../src/lib/evalConfusion";
import { compareModels, modelSetCount } from "../src/lib/evalModels";
import { buildOverview, fieldViews, type OverviewRun } from "../src/lib/evalOverview";
import type { FieldRow } from "../src/lib/evalReport";
import { formatPercent } from "../src/lib/percent";
import { buildVariantConfusion } from "../src/lib/evalVariant";
import { ConfusionMatrix, VariantMatrix } from "../src/ui/evals/ConfusionMatrix";
import { EmptyState } from "../src/ui/evals/EvalsPage";
import { FieldsPanel } from "../src/ui/evals/FieldsPanel";
import { ModelsPanel } from "../src/ui/evals/ModelsPanel";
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

  it("renders the form variant matrix with a row and a column for each variant", () => {
    const cells = buildVariantConfusion([{ expected: "form_a", predicted: "form_a" }, { expected: "form_b", predicted: "unknown" }]);
    const html = renderToStaticMarkup(<VariantMatrix variants={{ cells, accuracy: 0.5 }} />);
    expect(html).toContain("Expected: Form B");
    expect(html).toContain("Predicted: Unknown");
    expect(html).toContain("50");
    expect(html.match(/<td/g)).toHaveLength(25);
    expect(renderToStaticMarkup(<VariantMatrix variants={null} />)).toContain("no form variant counts");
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

describe("eval runs per model", () => {
  const withModels = (id: string, startedAt: number, precision: number, extract?: string): OverviewRun => ({
    ...run(id, startedAt, precision),
    ...(extract ? { models: { classify: "openai/gpt-4o-mini", extract } } : {}),
  });

  it("keeps the latest run of each model set and counts the runs", () => {
    const rows = compareModels(
      [withModels("r4", 4, 0.9, "vendor/b"), withModels("r3", 3, 0.8, "openai/gpt-4o"), withModels("r2", 2, 0.5, "vendor/b"), withModels("r1", 1, 0.4)],
      8,
    );
    expect(rows.map((r) => [r.runId, r.runs, r.precision])).toEqual([["r4", 2, 0.9], ["r3", 1, 0.8], ["r1", 1, 0.4]]);
    expect(rows[2]?.models).toBeNull();
    expect(rows[0]?.classifyAccuracy).toBe(0.5);
    expect(modelSetCount(rows)).toBe(3);
  });

  it("keeps runs of other layers or modes apart and limits the rows", () => {
    const live = { ...withModels("r2", 2, 0.7, "vendor/b"), layer: "local" as const, mode: "live" as const };
    expect(compareModels([live, withModels("r1", 1, 0.9, "vendor/b")], 8)).toHaveLength(2);
    expect(compareModels([withModels("r3", 3, 1, "vendor/c"), withModels("r2", 2, 1, "vendor/b"), withModels("r1", 1, 1, "vendor/c")], 1)).toEqual([
      expect.objectContaining({ runId: "r3", runs: 2 }),
    ]);
  });

  it("renders the models panel and asks for a second model set", () => {
    const one = renderToStaticMarkup(<ModelsPanel rows={compareModels([withModels("r1", 1, 0.9, "vendor/b")], 8)} />);
    expect(one).toContain("vendor/b");
    expect(one).toContain("--extract-model");
    const two = renderToStaticMarkup(<ModelsPanel rows={compareModels([withModels("r2", 2, 0.9, "vendor/b"), withModels("r1", 1, 0.9)], 8)} />);
    expect(two).toContain("Not recorded");
    expect(two).not.toContain("--extract-model");
  });

  it("shows the models of the last run in the overview", () => {
    const latest = withModels("r1", 1, 1, "vendor/b");
    expect(buildOverview(latest, [latest], 12).models?.extract).toBe("vendor/b");
    expect(buildOverview(run("r0", 0, 1), [run("r0", 0, 1)], 12).models).toBeNull();
  });
});
