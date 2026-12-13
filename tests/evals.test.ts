import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { CONFIG } from "../src/config";
import { evalCase, evalGolden, recordedClient, type GoldenCase } from "../src/lib/evalRun";
import { buildReport, diffReports, gateReport, parseBaseline, toBaseline } from "../src/lib/evalReport";
import { scoreLabel, scoreLabels, scoreMetrics, sumScores, valuesEqual } from "../src/lib/evalScore";
import { ENV_KEYS, readEnv } from "../src/lib/env";
import { checkLabelQuotes, loadGoldenCases, loadLabelFiles } from "../src/lib/goldenLoad";
import { GoldenCaseSchema, labelsOf, splitPages } from "../src/lib/labels";
import { safeEqual } from "../src/lib/safeEqual";
import { setByPath } from "../src/lib/paths";

const cases = loadGoldenCases("fixtures/eval");
const byName = (n: string) => cases.find((c) => c.name === n)!;
const lpa = byName("synthetic-lpa");

const found = (value: unknown, page = 1) => ({ value, status: "found", evidence: { quote: "q", page } });

describe("label scoring", () => {
  it("scores a correct value, a wrong value and a miss", () => {
    const l = { path: "a", status: "found" as const, value: 2, page: 3 };
    expect(scoreLabel(l, found(2, 3))).toMatchObject({ expected: 1, predicted: 1, correct: 1, pageChecked: 1, pageCorrect: 1 });
    expect(scoreLabel(l, found(2, 4))).toMatchObject({ correct: 1, pageChecked: 1, pageCorrect: 0 });
    expect(scoreLabel(l, found(3))).toMatchObject({ expected: 1, predicted: 1, correct: 0 });
    expect(scoreLabel(l, undefined)).toMatchObject({ expected: 1, predicted: 0, correct: 0 });
    expect(scoreLabel(l, { value: null, status: "not_found" })).toMatchObject({ predicted: 0 });
  });

  it("counts a guess for a not_found label as a wrong prediction", () => {
    const l = { path: "a", status: "not_found" as const };
    expect(scoreLabel(l, found(5))).toMatchObject({ expected: 0, predicted: 1, correct: 0, abstainOk: 0 });
    expect(scoreLabel(l, { value: null, status: "not_found" })).toMatchObject({ predicted: 0, abstainOk: 1 });
  });

  it("accepts only an ambiguous answer for an ambiguous label", () => {
    const l = { path: "a", status: "ambiguous" as const };
    expect(scoreLabel(l, { value: 1, status: "ambiguous" })).toMatchObject({ correct: 1 });
    expect(scoreLabel(l, found(1))).toMatchObject({ predicted: 1, correct: 0 });
  });

  it("compares numbers, strings and booleans", () => {
    expect(valuesEqual(1.5, 1.5 + 1e-12)).toBe(true);
    expect(valuesEqual("A  b", "a B")).toBe(true);
    expect(valuesEqual(true, false)).toBe(false);
  });

  it("computes precision first, recall and accuracy", () => {
    const labels = [
      { path: "a", status: "found" as const, value: 1 },
      { path: "b", status: "found" as const, value: 2 },
      { path: "c", status: "not_found" as const },
    ];
    const scores = scoreLabels(labels, { a: found(1), b: found(9), c: { value: null, status: "not_found" } });
    const m = scoreMetrics(sumScores(Object.values(scores)));
    expect(m).toMatchObject({ precision: 0.5, recall: 0.5, accuracy: 2 / 3, pageAccuracy: null });
    expect(scoreMetrics(sumScores([])).precision).toBeNull();
  });
});

describe("golden files", () => {
  it("loads the W-9 case, the synthetic LPA and the missing-terms case", () => {
    expect(cases.map((c) => c.name).sort()).toEqual([
      "lpa-admin-fee-not-management-fee",
      "lpa-terms-not-stated",
      "lpa-third-synthetic",
    "lpa-variant-form-a",
    "lpa-variant-form-b",
    "lpa-variant-form-c",
    "lpa-variant-form-d",
    "lpa-variant-unknown",
      "other-invoice-synthetic",
      "other-letter-synthetic",
      "other-statement-synthetic",
      "packet-lpa-letter-synthetic",
      "packet-w9-lpa-synthetic",
      "scanned-w9-form",
      "scanned-w9-poor",
      "synthetic-lpa",
      "w9-filled-synthetic",
      "w9-second-synthetic",
      "w9-third-synthetic",
    ]);
    expect(lpa.pages.length).toBeGreaterThanOrEqual(10);
    expect(lpa.pages.length).toBeLessThanOrEqual(15);
  });

  it("covers the hard cases", () => {
    const text = lpa.pages.map((p) => p.text).join("\n");
    expect(text).toMatch(/two percent \(2\.0%\)/);
    expect(text).toMatch(/steps down/);
    expect(text).toMatch(/as defined in Section 1\.1/);
    expect(text).toMatch(/Side Letter/);
    expect(text).toMatch(/Most Favored Nation/);
    const paths = labelsOf(lpa).map((l) => l.path);
    expect(paths).toEqual(
      expect.arrayContaining(["carry_pct", "hurdle_pct", "side_letter_fee_pct", "mfn_clause_present", "management_fee_schedule[1].step_down"]),
    );
  });

  it("has a quote on the labeled page for each found label", () => {
    expect(checkLabelQuotes(labelsOf(lpa), lpa.pages)).toEqual([]);
    expect(checkLabelQuotes([{ path: "x", status: "found", quote: "no such text", page: 2 }], lpa.pages)).toEqual(["x: quote is not on page 2"]);
    expect(checkLabelQuotes([{ path: "x", status: "found", quote: "q", page: 99 }], lpa.pages)).toEqual(["x: page 99 does not exist"]);
    expect(checkLabelQuotes([{ path: "x", status: "not_found" }], lpa.pages)).toEqual([]);
  });

  it("splits markdown into pages and rejects a case without pages or labels", () => {
    expect(splitPages("a\n<!-- page -->\nb\n")).toEqual([{ page: 1, text: "a" }, { page: 2, text: "b" }]);
    expect(GoldenCaseSchema.safeParse({ name: "x", llm: {}, labels: [] }).success).toBe(false);
    expect(GoldenCaseSchema.safeParse({ name: "x", llm: {}, pages: [] }).success).toBe(false);
  });

  it("keeps every real-document label unverified and holds no document text", () => {
    const files = loadLabelFiles("fixtures/labels");
    expect(files.length).toBeGreaterThanOrEqual(3);
    for (const f of files) {
      expect(f.labels.every((l) => l.verified === false)).toBe(true);
      expect(JSON.stringify(f).length).toBeLessThan(20_000);
    }
  });
});

describe("eval run", () => {
  it("scores the synthetic LPA at 100% with no issues", async () => {
    const r = await evalCase(lpa);
    expect(r.total.precision).toBe(1);
    expect(r.total.recall).toBe(1);
    expect(r.status).toBe("complete");
    expect(r.statusOk).toBe(true);
    expect(r.issues).toBe(0);
    expect(r.total.pageAccuracy).toBe(1);
    expect(r.usage.costUsd).toBeGreaterThan(0);
  });

  it("sends a document without a fee schedule to review and abstains", async () => {
    const r = await evalCase(byName("lpa-terms-not-stated"));
    expect(r.status).toBe("needs_review");
    expect(r.issueCodes).toEqual(["rule_no_fee_schedule"]);
    expect(r.total.predicted).toBe(0);
    expect(r.total.accuracy).toBe(1);
  });

  it("lowers precision when the model guesses a value for a missing field", async () => {
    const c = structuredClone<GoldenCase>(byName("lpa-terms-not-stated"));
    setByPath(c.llm["lpa"], "carry_pct", { value: 20, status: "found", evidence: { quote: "ten (10) years", page: 2 }, confidence: 0.9 });
    const r = await evalCase(c);
    expect(r.perField["carry_pct"]).toMatchObject({ predicted: 1, correct: 0, abstainOk: 0 });
    expect(r.issueCodes).toEqual(expect.arrayContaining(["value_not_in_quote"]));
  });

  it("flags a quote that is not on its page and lowers precision for a wrong value", async () => {
    const c = structuredClone<GoldenCase>(lpa);
    setByPath(c.llm["lpa"], "carry_pct.value", 25);
    setByPath(c.llm["lpa"], "hurdle_pct.evidence.quote", "A sentence that the document does not have at all.");
    const r = await evalCase(c);
    expect(r.status).toBe("needs_review");
    expect(r.issueCodes).toEqual(expect.arrayContaining(["value_not_in_quote", "quote_not_on_page"]));
    expect(r.total.precision).toBeCloseTo(8 / 9);
  });

  it("marks a case when the review status is not the expected one", async () => {
    const r = await evalCase({ ...lpa, expectedStatus: "needs_review" }, recordedClient(lpa));
    expect(r.statusOk).toBe(false);
  });

  it("counts unverified labels apart", async () => {
    const labels = labelsOf(lpa).map((l, i) => (i === 0 ? { ...l, verified: false } : l));
    const r = await evalCase({ ...lpa, labels });
    expect(r.unverifiedLabels).toBe(1);
    expect(r.verifiedTotal.labels).toBe(labels.length - 1);
  });
});

describe("report, gate and diff", () => {
  it("builds cost and latency for each document", async () => {
    let t = 0;
    const r = await evalCase(lpa, undefined, () => (t += 5));
    const report = buildReport([r, await evalCase(byName("w9-filled-synthetic"))]);
    expect(report.cases).toHaveLength(2);
    expect(report.cases[0]).toMatchObject({ latencyMs: 5, promptTokens: 300 });
    expect(report.costUsd).toBeCloseTo(0.006);
    expect(report.perField.find((f) => f.path === "carry_pct")?.precision).toBe(1);
    expect(buildReport([]).avgLatencyMs).toBe(0);
  });

  it("passes the committed baseline", async () => {
    const golden = await Promise.all(cases.map((c) => evalGolden(c)));
    const report = buildReport(golden.flatMap((g) => g.results));
    const baseline = parseBaseline(readFileSync("fixtures/baseline/ci.json", "utf8"));
    expect(gateReport(report, baseline)).toEqual([]);
    expect(golden.flatMap((g) => g.problems)).toEqual([]);
    expect(baseline.perField["carry_pct"]?.precision).toBe(1);
  });

  it("fails the gate when precision drops below the baseline", async () => {
    const good = buildReport([await evalCase(lpa)]);
    const bad = structuredClone<GoldenCase>(lpa);
    setByPath(bad.llm["lpa"], "hurdle_pct.value", 9);
    const worse = buildReport([await evalCase(bad)]);
    const problems = gateReport(worse, toBaseline(good));
    expect(problems.some((p) => p.startsWith("hurdle_pct: precision dropped from 1 to 0"))).toBe(true);
    expect(problems.some((p) => p.startsWith("total: precision dropped"))).toBe(true);
    expect(problems.some((p) => p.includes(`precision ${worse.cases[0]!.precision} < ${CONFIG.thresholds.evalMinPrecision}`))).toBe(true);
    expect(gateReport(good, toBaseline(good))).toEqual([]);
    expect(gateReport(good, null)).toEqual([]);
  });

  it("fails the gate on low recall and on a wrong review status", async () => {
    const report = buildReport([await evalCase(lpa)]);
    const weak = { ...report, cases: [{ ...report.cases[0]!, recall: 0.1, statusOk: false }] };
    expect(gateReport(weak, null)).toEqual([
      "synthetic-lpa: review status is complete, not as expected",
      `synthetic-lpa: recall 0.1 < ${CONFIG.thresholds.evalMinRecall}`,
    ]);
  });

  it("lists the differences from the previous run", async () => {
    const good = buildReport([await evalCase(lpa)]);
    const bad = structuredClone<GoldenCase>(lpa);
    setByPath(bad.llm["lpa"], "carry_pct.value", 25);
    const worse = buildReport([await evalCase(bad)]);
    expect(diffReports(null, good)).toEqual([]);
    expect(diffReports(good, good)).toEqual([]);
    const diffs = diffReports(good, worse);
    expect(diffs).toEqual(
      expect.arrayContaining([
        { kind: "field", key: "carry_pct", metric: "precision", before: 1, after: 0 },
        { kind: "case", key: "synthetic-lpa", metric: "status", before: "complete", after: "needs_review" },
      ]),
    );
    const added = diffReports({ perField: [], cases: [] }, good);
    expect(added.length).toBeGreaterThan(0);
  });
});

describe("ingest token", () => {
  it("compares tokens without an early exit", () => {
    expect(safeEqual("abcdef", "abcdef")).toBe(true);
    expect(safeEqual("abcdef", "abcdeg")).toBe(false);
    expect(safeEqual("abc", "abcdef")).toBe(false);
  });

  it("needs a token of 16 characters or more", () => {
    expect(readEnv({ EVAL_INGEST_TOKEN: "x".repeat(16) }).EVAL_INGEST_TOKEN).toHaveLength(16);
    expect(() => readEnv({ EVAL_INGEST_TOKEN: "short" })).toThrow(/EVAL_INGEST_TOKEN/);
  });
});

describe("env keys", () => {
  it("lists every variable that the schema reads", () => {
    expect(ENV_KEYS).toContain("EVAL_INGEST_TOKEN");
    expect(ENV_KEYS).toContain("OPENROUTER_API_KEY");
  });
});
