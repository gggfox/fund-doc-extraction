import { describe, expect, it } from "vitest";
import { cachedShare, rollupCosts, runLatencyMs, runStartMs, type RollupRun } from "../src/lib/costRollup";

const DAY = 86_400_000;
const NOW = Date.UTC(2026, 11, 11, 12);
const models = { classify: "openai/gpt-4o-mini", extract: "openai/gpt-4o" };

const run = (over: Partial<RollupRun> & { daysAgo?: number } = {}): RollupRun => ({
  _creationTime: NOW - (over.daysAgo ?? 0) * DAY,
  docType: "w9",
  models,
  usage: { promptTokens: 1000, completionTokens: 100, cachedTokens: 400, costUsd: 0.01 },
  latencyMs: 2000,
  ...over,
});

describe("rollupCosts", () => {
  it("sums cost, tokens, cached tokens and latency by day", () => {
    const out = rollupCosts([run(), run({ latencyMs: 4000 }), run({ daysAgo: 1 })], { nowMs: NOW, days: 7 });
    expect(out.byDay.map((r) => r.key)).toEqual(["2026-12-11", "2026-12-10"]);
    const today = out.byDay[0];
    expect(today).toMatchObject({ runs: 2, promptTokens: 2000, completionTokens: 200, cachedTokens: 800 });
    expect(today?.costUsd).toBeCloseTo(0.02);
    expect(today?.avgLatencyMs).toBe(3000);
  });

  it("groups by document type and by model pair", () => {
    const out = rollupCosts(
      [run(), run({ docType: "lpa" }), run({ models: { classify: "a/b", extract: "a/b" } })],
      { nowMs: NOW, days: 7 },
    );
    expect(out.byDocType.map((r) => [r.key, r.runs])).toEqual([["w9", 2], ["lpa", 1]]);
    expect(out.byModel.map((r) => r.key).sort()).toEqual(["a/b", "openai/gpt-4o-mini + openai/gpt-4o"]);
  });

  it("counts unknown cost runs and keeps them out of the sum", () => {
    const out = rollupCosts([run(), run({ usage: { promptTokens: 5, completionTokens: 5, cachedTokens: 0, costUsd: null } })], { nowMs: NOW, days: 7 });
    expect(out.byDay[0]).toMatchObject({ costUnknownRuns: 1 });
    expect(out.byDay[0]?.costUsd).toBeCloseTo(0.01);
  });

  it("returns a null average latency when no run has latency", () => {
    const noLatency: RollupRun = { _creationTime: NOW, docType: "w9", models, usage: { promptTokens: 1, completionTokens: 1, cachedTokens: 0, costUsd: 0 } };
    const out = rollupCosts([noLatency], { nowMs: NOW, days: 7 });
    expect(out.byDay[0]?.avgLatencyMs).toBeNull();
    expect(out.byDay[0]?.latencyRuns).toBe(0);
  });

  it("drops runs older than the day window", () => {
    const out = rollupCosts([run(), run({ daysAgo: 10 })], { nowMs: NOW, days: 7 });
    expect(out.byDay).toHaveLength(1);
  });

  it("caps the day window at the configured limit", () => {
    const out = rollupCosts([run({ daysAgo: 100 })], { nowMs: NOW, days: 1000 });
    expect(out.byDay).toHaveLength(0);
  });
});

describe("cachedShare", () => {
  it("is cached tokens over prompt tokens", () => {
    expect(cachedShare({ promptTokens: 1000, cachedTokens: 400 })).toBeCloseTo(0.4);
  });
  it("is null with no prompt tokens", () => {
    expect(cachedShare({ promptTokens: 0, cachedTokens: 0 })).toBeNull();
  });
});

describe("runLatencyMs", () => {
  it("measures from the earliest step start to the end", () => {
    expect(runLatencyMs([1000, 500, 2000], 5500)).toBe(5000);
  });
  it("is null with no step rows", () => {
    expect(runLatencyMs([], 5500)).toBeNull();
  });
  it("never goes below zero", () => {
    expect(runLatencyMs([9000], 5500)).toBe(0);
  });
});

describe("runStartMs", () => {
  it("returns the earliest step start of the current run", () => {
    expect(runStartMs([1000, 500, 2000])).toBe(500);
  });
  it("returns null without steps", () => {
    expect(runStartMs([])).toBeNull();
  });
});
