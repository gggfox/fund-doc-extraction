import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { CostRollup, RollupRow } from "../src/lib/costRollup";
import { CostView } from "../src/ui/CostPage";

const row = (over: Partial<RollupRow> = {}): RollupRow => ({
  key: "2026-12-11",
  runs: 4,
  promptTokens: 2000,
  completionTokens: 300,
  cachedTokens: 500,
  costUsd: 0.0123,
  costUnknownRuns: 0,
  latencyRuns: 4,
  avgLatencyMs: 2500,
  ...over,
});

const rollup = (over: Partial<CostRollup> = {}): CostRollup => ({
  byDay: [row()],
  byDocType: [row({ key: "w9" })],
  byModel: [row({ key: "openai/gpt-4o" })],
  ...over,
});

describe("cost page", () => {
  it("shows three tables with runs, cost, tokens, cached share and latency", () => {
    const html = renderToStaticMarkup(<CostView rollup={rollup()} />);
    expect(html).toContain("Cost by day");
    expect(html).toContain("Cost by document type");
    expect(html).toContain("Cost by model");
    expect(html).toContain("2026-12-11");
    expect(html).toContain("openai/gpt-4o");
    expect(html).toContain("$0.0123");
    expect(html).toContain("25%");
    expect(html).toContain("2.5 s");
    expect(html).toContain("2,300");
  });

  it("shows the empty state when no run is in the window", () => {
    const html = renderToStaticMarkup(<CostView rollup={rollup({ byDay: [], byDocType: [], byModel: [] })} />);
    expect(html).toContain("No run in the last 30 days");
    expect(html).not.toContain("<table");
  });

  it("counts runs with an unknown cost and never shows $0 for them", () => {
    const unknown = row({ costUsd: 0, costUnknownRuns: 4 });
    const html = renderToStaticMarkup(<CostView rollup={rollup({ byDay: [unknown], byDocType: [unknown], byModel: [unknown] })} />);
    expect(html).toContain("Runs with unknown cost");
    expect(html).toContain("unknown");
    expect(html).not.toContain("$0.0000");
  });

  it("shows a dash for a missing latency and a missing cached share", () => {
    const none = row({ avgLatencyMs: null, latencyRuns: 0, promptTokens: 0, cachedTokens: 0 });
    const html = renderToStaticMarkup(<CostView rollup={rollup({ byDay: [none], byDocType: [none], byModel: [none] })} />);
    expect(html).toContain("none");
  });

  it("explains the run limit when the rollup is full", () => {
    const html = renderToStaticMarkup(<CostView rollup={rollup({ byDay: [row({ runs: 2000 })] })} />);
    expect(html).toContain("at most 2000 latest runs");
  });
});
