import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { CONFIG } from "../src/config";
import { gate, metrics, scoreFields } from "../src/lib/evalMetrics";
import type { GoldenCase } from "../src/lib/evalRun";
import { recordedClient } from "../src/lib/evalRun";
import { normalizeNumber, numbersIn, parseWithNumberCoercion } from "../src/lib/normalize";
import { buildRefGraph } from "../src/lib/refgraph";
import { getByPath, setByPath } from "../src/lib/paths";
import { buildEvidence, expandWithReferences } from "../src/lib/stages/evidence";
import { evaluateStage } from "../src/lib/stages/logic";
import { memoryOps } from "../src/lib/stages/memory";
import { runStages } from "../src/lib/stages/run";
import { QuarantineError, STAGES } from "../src/lib/stages/types";
import { LpaFeeTermsSchema } from "../src/lib/schemas/lpa";
import { recordedLlm } from "../src/lib/recorded";
import { verifyField } from "../src/lib/verify";

const golden = JSON.parse(readFileSync("fixtures/eval/w9-filled.json", "utf8")) as GoldenCase;

describe("runStages", () => {
  it("runs the stages in order for a W-9", async () => {
    const ops = memoryOps(golden.pages, recordedClient(golden));
    const r = await runStages(ops, "j");
    expect(r.status).toBe("complete");
    expect(ops.state.calls).toEqual(STAGES.slice());
    expect(ops.state.runs).toHaveLength(1);
    expect(ops.state.usage.promptTokens).toBeGreaterThan(0);
  });

  it("stops before parse when the scan does not pass", async () => {
    const ops = memoryOps(golden.pages, recordedClient(golden));
    ops.scan = async () => ({ ok: false, reason: "infected" });
    await expect(runStages(ops, "j")).rejects.toThrow(QuarantineError);
    expect(ops.state.calls).toEqual(["ingest"]);
  });

  it("skips evidence and extract for unsupported types", async () => {
    const llm = recordedLlm({ classification: () => ({ doc_type: "other", confidence: 0.9 }) });
    const ops = memoryOps(golden.pages, llm);
    const r = await runStages(ops, "j");
    expect(r.status).toBe("needs_review");
    expect(ops.state.calls).not.toContain("extract");
    expect(ops.state.calls).not.toContain("evidence");
  });

  it("stops with a budget issue when the token limit is reached", async () => {
    const ops = memoryOps(golden.pages, recordedClient(golden));
    ops.state.usage = { promptTokens: CONFIG.limits.maxTokensPerDoc, completionTokens: 0, cachedTokens: 0, costUsd: 0 };
    const r = await runStages(ops, "j");
    expect(r.status).toBe("needs_review");
    expect(r.issues.map((i) => i.code)).toContain("budget_exceeded");
    expect(ops.state.calls).not.toContain("extract");
  });

  it("stops with a budget issue when the cost limit is reached", async () => {
    const llm = recordedClient(golden);
    const ops = memoryOps(golden.pages, llm);
    ops.state.usage = { promptTokens: 0, completionTokens: 0, cachedTokens: 0, costUsd: CONFIG.limits.maxCostUsdPerDoc };
    expect((await runStages(ops, "j")).issues[0]?.code).toBe("budget_exceeded");
  });
});

describe("limits", () => {
  it("sets a finite retry limit for every retried stage", () => {
    for (const r of Object.values(CONFIG.retries)) {
      expect(r.maxAttempts).toBeGreaterThanOrEqual(1);
      expect(r.maxAttempts).toBeLessThanOrEqual(5);
    }
  });
});

describe("evidence", () => {
  it("passes the whole document when it fits", async () => {
    const e = await buildEvidence(golden.pages, "w9");
    expect(e.strategy).toBe("whole_document");
    expect(e.issues).toEqual([]);
  });

  it("truncates and flags a document over the limit", async () => {
    const big = Array.from({ length: 40 }, (_, i) => ({ page: i + 1, text: "x".repeat(20_000) }));
    const e = await buildEvidence(big, "w9");
    expect(e.strategy).toBe("truncated");
    expect(e.tokens).toBeLessThanOrEqual(e.budgetTokens);
    expect(e.issues.map((i) => i.code)).toEqual(["evidence_truncated"]);
  });

  it("adds sections that a selected section references", () => {
    const text = "1. Fees\nSee Section 2 for terms.\n\n2. Terms\nTerm text.\n\n3. Other\nUnrelated.";
    const graphSections = expandWithReferences(text, []);
    expect(graphSections).toEqual([]);
    const first = buildRefGraph(text).sections[0]!;
    const ids = expandWithReferences(text, [first]).map((s) => s.title);
    expect(ids.length).toBe(2);
  });
});

describe("number normalization", () => {
  it("parses common formats", () => {
    expect(normalizeNumber("1,250.50")).toBe(1250.5);
    expect(normalizeNumber("2%")).toBe(2);
    expect(normalizeNumber("(5)")).toBe(-5);
    expect(normalizeNumber("abc")).toBeNull();
    expect(numbersIn("a fee of 1.5% and $2,000")).toEqual([1.5, 2000]);
    expect(numbersIn("two percent (2.0%) per annum")).toEqual([-2, 2]);
  });

  it("coerces a numeric string only where the schema wants a number", () => {
    const f = (value: unknown) => ({ value, status: "found", evidence: { quote: "2%", page: 1 }, confidence: 0.9 });
    const raw = {
      management_fee_schedule: [],
      carry_pct: f("20%"),
      hurdle_pct: f(8),
      side_letter_fee_pct: f(null),
      mfn_clause_present: f(null),
    };
    const out = parseWithNumberCoercion(LpaFeeTermsSchema, raw) as { carry_pct: { value: number } };
    expect(out.carry_pct.value).toBe(20);
    expect(() => parseWithNumberCoercion(LpaFeeTermsSchema, { ...raw, carry_pct: f("twenty") })).toThrow();
  });

  it("flags a number that is not in its quote", () => {
    const pages = [{ page: 1, text: "Carry is 20% of profit." }];
    const field = (value: number) => ({
      value,
      status: "found" as const,
      evidence: { quote: "Carry is 20% of profit.", page: 1 },
      confidence: 0.9,
    });
    expect(verifyField("carry", field(20), pages)).toEqual([]);
    expect(verifyField("carry", field(25), pages).map((i) => i.code)).toEqual(["value_not_in_quote"]);
  });
});

describe("paths", () => {
  it("reads and writes nested paths", () => {
    const doc = { a: [{ b: { value: 1 } }] };
    expect(getByPath(doc, "a[0].b.value")).toBe(1);
    expect(setByPath(doc, "a[0].b.value", 2)).toBe(true);
    expect(doc.a[0]!.b.value).toBe(2);
    expect(setByPath(doc, "a[3].b.value", 2)).toBe(false);
  });
});

describe("evaluate", () => {
  it("scores precision first", () => {
    const fields = {
      name: { value: "Jane", status: "found" },
      tin: { value: "x", status: "found" },
      zip: { value: null, status: "not_found" },
    };
    const scores = scoreFields({ name: "Jane", tin: "y", zip: "62701" }, fields);
    const total = { expected: 3, predicted: 2, correct: 1 };
    expect(scores["zip"]).toEqual({ expected: 1, predicted: 0, correct: 0 });
    expect(metrics(total)).toEqual({ precision: 0.5, recall: 1 / 3, accuracy: 1 / 3 });
    expect(gate(metrics(total), { precision: 1, recall: 0.8 })).toHaveLength(2);
  });

  it("scores a rerun against human corrections", () => {
    const fields = { name: { value: "Jane", status: "found" } };
    expect(evaluateStage(fields, [{ path: "name", expected: "Jane" }])).toEqual({ checked: 1, correct: 1, precision: 1 });
    expect(evaluateStage(fields, [])).toBeNull();
  });
});
