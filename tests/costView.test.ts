import { describe, expect, it } from "vitest";
import { CONFIG } from "../src/config";
import type { RollupRow } from "../src/lib/costRollup";
import { costText as costTextWith, rollupTotals, rollupView } from "../src/lib/costView";
import { EN } from "../src/ui/copy";
import { formatUsd } from "../src/ui/format";

const costText = (r: RollupRow) =>
  costTextWith(r, { unknown: EN.cost.unknown, usd: (n) => formatUsd(n, "en"), partial: EN.cost.partial });

const row = (over: Partial<RollupRow> = {}): RollupRow => ({
  key: "w9",
  runs: 2,
  promptTokens: 1000,
  completionTokens: 100,
  cachedTokens: 400,
  costUsd: 0.02,
  costUnknownRuns: 0,
  latencyRuns: 2,
  avgLatencyMs: 3000,
  ...over,
});

describe("costText", () => {
  it("shows the sum when each cost is known", () => {
    expect(costText(row())).toBe("$0.0200");
  });

  it("shows the unknown count next to a partial sum", () => {
    expect(costText(row({ costUnknownRuns: 1 }))).toBe("$0.0200+ (1 unknown)");
  });

  it("never shows $0 when every run has an unknown cost", () => {
    expect(costText(row({ costUsd: 0, costUnknownRuns: 2 }))).toBe("unknown");
  });
});

describe("rollupTotals", () => {
  it("adds the rows and recomputes the average latency", () => {
    const total = rollupTotals([row(), row({ runs: 1, latencyRuns: 1, avgLatencyMs: 6000, costUnknownRuns: 1, cachedTokens: 0 })]);
    expect(total).toMatchObject({ runs: 3, promptTokens: 2000, cachedTokens: 400, costUnknownRuns: 1, latencyRuns: 3 });
    expect(total.costUsd).toBeCloseTo(0.04);
    expect(total.avgLatencyMs).toBe(4000);
  });

  it("has no average latency when no run has a latency", () => {
    expect(rollupTotals([row({ latencyRuns: 0, avgLatencyMs: null })]).avgLatencyMs).toBeNull();
  });

  it("is empty for no rows", () => {
    expect(rollupTotals([])).toMatchObject({ runs: 0, costUsd: 0, avgLatencyMs: null });
  });
});

describe("rollupView", () => {
  const rollup = (runs: number) => ({ byDay: runs === 0 ? [] : [row({ runs })], byDocType: [], byModel: [] });

  it("is empty when no run is in the window", () => {
    expect(rollupView(rollup(0))).toEqual({ kind: "empty" });
  });

  it("is ready with the day window from the config", () => {
    expect(rollupView(rollup(5))).toMatchObject({ kind: "ready", days: CONFIG.limits.costRollupDays, limited: false });
  });

  it("marks the limit when the run cap is reached", () => {
    expect(rollupView(rollup(CONFIG.limits.costRollupRuns))).toMatchObject({ kind: "ready", limited: true });
  });
});
