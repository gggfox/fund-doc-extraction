import { describe, expect, it } from "vitest";
import { z } from "zod";
import { CONFIG } from "../src/config";
import { extractRequest } from "../src/lib/extract";
import { normalizeDoc } from "../src/lib/fieldNormalize";
import { DOC_TYPE_DEFS } from "../src/lib/doctypes";
import { recordedClient } from "../src/lib/evalRun";
import { openRouterClient } from "../src/lib/llm";
import { lpaRules } from "../src/lib/lpaRules";
import { recordedLlm } from "../src/lib/recorded";
import { DEFAULT_MODEL_SETTINGS } from "../src/lib/modelConfig";
import { runKey } from "../src/lib/runKey";
import { buildEvidence, keywordRetriever } from "../src/lib/stages/evidence";
import { classifyStage, extractStage } from "../src/lib/stages/logic";
import { memoryOps } from "../src/lib/stages/memory";
import { documentRun, runStages } from "../src/lib/stages/run";
import { badgesFor, finishRow, pipelineView, startRow } from "../src/lib/stepProgress";
import { contextBudgetTokens, estimateTokens, fitsContext } from "../src/lib/tokens";
import { ZERO_USAGE } from "../src/lib/llm";
import { collectFields, fieldGuards } from "../src/lib/verify";
import { guard, guardSummary } from "../src/lib/guards";
import { runPipeline } from "../src/lib/pipeline";
import type { Page } from "../src/lib/types";
import { bodyJson, fakeFetch, w9Golden } from "./support";
import { getByPath } from "../src/lib/paths";

const golden = w9Golden();

const f = (value: unknown, quote = "q", page = 1) => ({
  value,
  status: value === null ? "not_found" : "found",
  evidence: value === null ? null : { quote, page },
  confidence: 0.9,
});

const lpaDoc = (over: Record<string, unknown> = {}) => ({
  management_fee_schedule: [
    { rate_pct: f(2), basis: f("committed_capital"), period_start: f("Initial Closing"), period_end: f("end of Investment Period"), step_down: f(false) },
    { rate_pct: f(1.5), basis: f("invested_capital"), period_start: f("End of Investment Period."), period_end: f("Termination"), step_down: f(true) },
  ],
  carry_pct: f(20),
  hurdle_pct: f(8),
  side_letter_fee_pct: f(null),
  mfn_clause_present: f(false),
  ...over,
});

function bigLpa(pageCount: number, charsPerPage = 3_500): Page[] {
  return Array.from({ length: pageCount }, (_, i) => {
    const n = i + 1;
    const body = `${n}. Clause ${n}\nGeneral terms for clause ${n}. `.padEnd(charsPerPage, "Filler text about notices and governing law. ");
    const head: Record<number, string> = {
      40: `${n}. Management Fee\nThe management fee is 2% of Committed Capital. See Section 41.\n`,
      41: `${n}. Committed Capital\n"Committed Capital" means the total commitments.\n`,
    };
    return { page: n, text: (head[n] ?? "") + body };
  });
}

describe("config limits", () => {
  it("fits a 110 page LPA and keeps an explicit page limit", () => {
    expect(CONFIG.limits.maxPages).toBeGreaterThanOrEqual(110);
    expect(Number.isFinite(CONFIG.limits.maxPages)).toBe(true);
  });

  it("keeps the context text below the workflow value size limit", () => {
    for (const model of [CONFIG.models.classify, CONFIG.models.extract]) {
      expect(contextBudgetTokens(model) * CONFIG.limits.charsPerToken).toBeLessThan(900_000);
    }
  });

  it("reserves enough overhead for the prompt text and schema", () => {
    const req = extractRequest("", DOC_TYPE_DEFS.lpa, "lpa");
    const overhead = estimateTokens(req.system + req.user + JSON.stringify(req.jsonSchema));
    expect(overhead).toBeLessThan(CONFIG.limits.promptOverheadTokens);
  });
});

describe("tokens", () => {
  it("counts before a call and fails closed for an unknown model", () => {
    expect(estimateTokens("a".repeat(350))).toBe(100);
    expect(fitsContext(CONFIG.models.extract, "short").fits).toBe(true);
    expect(fitsContext(CONFIG.models.extract, "x".repeat(2_000_000)).fits).toBe(false);
    expect(() => contextBudgetTokens("unknown/model")).toThrow(/No context window/);
  });
});

describe("context fit", () => {
  it("sends the whole document when it fits", async () => {
    const e = await buildEvidence(bigLpa(20), "lpa");
    expect(e.strategy).toBe("whole_document");
    expect(e.guards[0]).toMatchObject({ name: "context_fit", passed: true });
    expect(e.guards[0]?.detail).toContain("whole_document");
  });

  it("falls back to section retrieval, keeps page markers and adds referenced sections", async () => {
    const pages = bigLpa(150);
    const e = await buildEvidence(pages, "lpa");
    expect(e.strategy).toBe("section_retrieval");
    expect(e.tokens).toBeLessThanOrEqual(e.budgetTokens);
    expect(e.text).toContain("[Page 40]");
    expect(e.text).toContain("The management fee is 2% of Committed Capital");
    expect(e.text).toContain('"Committed Capital" means');
    expect(e.sectionsIncluded).toBeGreaterThan(0);
    expect(e.sectionsIncluded).toBeLessThan(e.sectionsTotal);
    expect(e.issues).toEqual([]);
  });

  it("cuts a section that alone is over budget and says so", async () => {
    const pages: Page[] = [
      { page: 1, text: "1. Management Fee\n" + "management fee text. ".repeat(40_000) },
      { page: 2, text: "2. Other\nOther." },
    ];
    const e = await buildEvidence(pages, "lpa");
    expect(e.strategy).toBe("section_retrieval");
    expect(e.issues.map((i) => i.code)).toEqual(["evidence_truncated"]);
    expect(e.guards[0]?.passed).toBe(false);
    expect(e.tokens).toBeLessThanOrEqual(e.budgetTokens);
  });

  it("flags truncation when no section matches", async () => {
    const pages: Page[] = Array.from({ length: 150 }, (_, i) => ({ page: i + 1, text: "plain text ".repeat(400) }));
    const e = await buildEvidence(pages, "lpa");
    expect(e.strategy).toBe("truncated");
    expect(e.issues.map((i) => i.code)).toEqual(["evidence_truncated"]);
    expect(e.guards[0]?.passed).toBe(false);
    expect(e.tokens).toBeLessThanOrEqual(e.budgetTokens);
  });

  it("returns no sections for a type without keywords", async () => {
    expect(await keywordRetriever({ docType: "w9", sections: [] })).toBeNull();
    expect(await keywordRetriever({ docType: "other", sections: [] })).toBeNull();
  });

  it("halts an LLM call whose prompt is over the budget", async () => {
    const llm = recordedLlm({ w9: () => golden.llm.w9 });
    const out = await extractStage("x".repeat(2_000_000), "w9", llm, { used: ZERO_USAGE });
    expect(out).toMatchObject({ ok: false, issue: { code: "context_too_large" } });
    expect(llm.calls).toHaveLength(0);
    const pages: Page[] = [{ page: 1, text: "x".repeat(CONFIG.limits.maxPageChars) }];
    expect((await classifyStage(pages, recordedLlm({ classification: () => ({ doc_type: "w9", confidence: 1 }) }), { used: ZERO_USAGE })).ok).toBe(true);
  });

  it("marks not_found fields for review after retrieval", async () => {
    const pages = bigLpa(150);
    const doc = lpaDoc({ carry_pct: f(null) });
    const llm = recordedLlm({
      classification: () => ({ doc_type: "lpa", confidence: 0.99 }),
      lpa: () => doc,
    });
    const r = documentRun(await runStages(memoryOps(pages, llm), "j"));
    expect(r.issues.map((i) => i.code)).toContain("not_found_after_retrieval");
  });
});

describe("non-deterministic steps", () => {
  it("sends temperature 0 with a strict JSON schema", async () => {
    let body: Record<string, any> = {};
    const fetchFn = fakeFetch(async (_url, init) => {
      body = z.record(z.string(), z.any()).parse(bodyJson(init));
      return new Response(JSON.stringify({ choices: [{ message: { content: "{}" } }], usage: {} }), { status: 200 });
    });
    await openRouterClient("k", fetchFn).completeJson({ model: "m", system: "s", user: "u", schemaName: "n", jsonSchema: { type: "object" } });
    expect(body["temperature"]).toBe(0);
    expect(body["response_format"].type).toBe("json_schema");
    expect(body["response_format"].json_schema.strict).toBe(true);
    expect(body["provider"].require_parameters).toBe(true);
  });

  it("puts the document before the instructions so a retry shares the cached prefix", async () => {
    const llm = recordedLlm({ w9: () => ({ bad: true }) });
    await extractStage("DOCTEXT", "w9", llm, { used: ZERO_USAGE });
    const [first, second] = llm.calls;
    expect(first!.user.startsWith("Document:\nDOCTEXT")).toBe(true);
    expect(second!.user.startsWith(first!.user)).toBe(true);
    expect(second!.user).toContain("failed validation");
  });

  it("sends the document to review when validation fails after one retry", async () => {
    const llm = recordedLlm({ classification: () => golden.llm.classification, w9: () => "not json" });
    const r = await runPipeline(golden.pages, llm);
    expect(r.status).toBe("needs_review");
    expect(r.issues.map((i) => i.code)).toContain("validation_failed");
    expect(llm.calls.filter((c) => c.schemaName === "w9")).toHaveLength(2);
  });

  it("sends a failed classification to review and keeps its cost", async () => {
    const llm = recordedLlm({ classification: () => ({ doc_type: "nope" }) });
    const out = await classifyStage(golden.pages, llm, { used: ZERO_USAGE });
    expect(out).toMatchObject({ ok: false, issue: { code: "validation_failed" } });
    expect(out.ok ? 0 : out.usage?.promptTokens).toBe(200);
    expect((await runPipeline(golden.pages, llm)).status).toBe("needs_review");
  });

  it("rethrows an error that is not a validation error", async () => {
    const llm = { completeJson: () => Promise.reject(new Error("network")) };
    await expect(classifyStage(golden.pages, llm, { used: ZERO_USAGE })).rejects.toThrow("network");
  });

  it("gives the same result for the same input", async () => {
    const a = await runPipeline(golden.pages, recordedClient(golden));
    const b = await runPipeline(golden.pages, recordedClient(golden));
    expect(b.fields).toEqual(a.fields);
  });
});

describe("normalize in code", () => {
  it("rescales a fraction when the quote shows a percent", () => {
    const { doc, guards } = normalizeDoc({ carry_pct: f(0.2, "carry of 20%"), hurdle_pct: f(8, "8%"), other: f("x") });
    expect(getByPath(doc, "carry_pct.value")).toBe(20);
    expect(getByPath(doc, "hurdle_pct.value")).toBe(8);
    expect(guards[0]?.detail).toContain("1 rescaled: carry_pct");
  });

  it("does not change a value that is not in the quote at all", () => {
    const { doc } = normalizeDoc({ carry_pct: f(7, "carry of 20%") });
    expect(getByPath(doc, "carry_pct.value")).toBe(7);
  });
});

describe("field guards", () => {
  it("lists a result for each guard", () => {
    const issues = [{ path: "a", code: "quote_not_on_page", message: "m" }, { path: "b", code: "low_confidence", message: "m" }];
    const a = fieldGuards("a", issues);
    expect(a.find((g) => g.name === "evidence_on_page")).toEqual({ name: "evidence_on_page", passed: false, detail: "quote_not_on_page" });
    expect(a.filter((g) => !g.passed)).toHaveLength(1);
    expect(fieldGuards("c", issues).every((g) => g.passed)).toBe(true);
    expect(collectFields({ x: f(1) })).toHaveLength(1);
  });

  it("summarizes guards", () => {
    expect(guardSummary([guard("a", true), guard("b", false, "x".repeat(2000))])).toEqual({ passed: 1, failed: ["b"] });
    expect(guard("b", false, "x".repeat(2000)).detail).toHaveLength(CONFIG.limits.eventErrorChars);
  });
});

describe("LPA business rules", () => {
  const codes = (doc: unknown) => lpaRules(doc).map((i) => i.code);

  it("accepts a clean schedule", () => {
    expect(codes(lpaDoc())).toEqual([]);
  });

  it("flags a fee outside the range", () => {
    const d = lpaDoc();
    d.management_fee_schedule[0]!.rate_pct = f(20);
    expect(codes(d)).toEqual(["rule_out_of_range"]);
  });

  it("flags periods that do not touch", () => {
    const d = lpaDoc();
    d.management_fee_schedule[1]!.period_start = f("fifth anniversary");
    expect(codes(d)).toEqual(["rule_periods_not_contiguous"]);
  });

  it("flags a step-down that does not lower the rate", () => {
    const d = lpaDoc();
    d.management_fee_schedule[1]!.rate_pct = f(2.5);
    expect(codes(d)).toEqual(["rule_step_down_not_lower"]);
  });

  it("flags an empty schedule, carry and hurdle out of range", () => {
    expect(codes(lpaDoc({ management_fee_schedule: [], carry_pct: f(80), hurdle_pct: f(60) }))).toEqual([
      "rule_no_fee_schedule",
      "rule_out_of_range",
      "rule_out_of_range",
    ]);
  });

  it("checks that a side letter lowers the fee", () => {
    expect(codes(lpaDoc({ side_letter_fee_pct: f(1.75) }))).toEqual([]);
    expect(codes(lpaDoc({ side_letter_fee_pct: f(2) }))).toEqual(["rule_side_letter_not_lower"]);
    expect(codes(lpaDoc({ side_letter_fee_pct: f(9) }))).toContain("rule_out_of_range");
    expect(codes(lpaDoc({ management_fee_schedule: [], side_letter_fee_pct: f(1) }))).toEqual(["rule_no_fee_schedule"]);
  });
});

describe("idempotency", () => {
  it("builds one key for one file, doc type, prompt version and schema version", () => {
    const k = runKey("abc", "lpa", DEFAULT_MODEL_SETTINGS.models);
    expect(k).toBe(`abc:lpa:${DOC_TYPE_DEFS.lpa.promptVersion}:${CONFIG.versions.schema.lpa}:openai/gpt-4o-mini+openai/gpt-4o+${CONFIG.models.verify}`);
    expect(runKey("abc", "w9", DEFAULT_MODEL_SETTINGS.models)).not.toBe(k);
    expect(runKey("abd", "lpa", DEFAULT_MODEL_SETTINGS.models)).not.toBe(k);
    expect(runKey("abc", "other", DEFAULT_MODEL_SETTINGS.models)).toContain(":0:");
  });

  it("builds a different key when a step model changes", () => {
    const base = DEFAULT_MODEL_SETTINGS.models;
    const k = runKey("abc", "lpa", base);
    expect(runKey("abc", "lpa", { ...base, classify: "typesafe/jev-router" })).not.toBe(k);
    expect(runKey("abc", "lpa", { ...base, extract: "openai/gpt-4o-mini" })).not.toBe(k);
  });
});

describe("step progress", () => {
  it("counts attempts and measures duration", () => {
    const a = startRow(undefined, "extract", 1_000);
    const retry = startRow(a, "extract", 2_000);
    expect(retry.attempts).toBe(2);
    const done = finishRow(retry, "succeeded", 2_500, { guards: [guard("schema_valid", true)] });
    expect(done.idempotentHit).toBe(false);
    expect(done.row).toMatchObject({ state: "succeeded", durationMs: 500, finishedAt: 2_500 });
  });

  it("does not apply a second finish: an idempotent hit", () => {
    const first = finishRow(startRow(undefined, "extract", 0), "succeeded", 10, { guards: [guard("a", true)] }).row;
    const again = finishRow(first, "succeeded", 99, { guards: [guard("b", false)] });
    expect(again.idempotentHit).toBe(true);
    expect(again.row.guards).toEqual(first.guards);
    expect(again.row.idempotentHits).toBe(1);
    expect(again.row.finishedAt).toBe(10);
  });

  it("caps the guards for a step", () => {
    const many = Array.from({ length: CONFIG.limits.maxGuardsPerStep + 5 }, (_, i) => guard(`g${i}`, true));
    expect(finishRow(startRow(undefined, "verify", 0), "failed", 5, { guards: many, error: "x" }).row.guards).toHaveLength(CONFIG.limits.maxGuardsPerStep);
  });

  it("shows every stage and the guard badges", () => {
    const ingest = { ...finishRow(startRow(undefined, "ingest", 0), "succeeded", 5, {}).row };
    const evidence = finishRow(startRow(undefined, "evidence", 0), "succeeded", 5, {
      contextPath: "section_retrieval",
      guards: [guard("context_fit", true)],
    }).row;
    const verify = finishRow(startRow(undefined, "verify", 0), "succeeded", 5, {
      guards: [guard("evidence_check", false, "x"), guard("business_rules", true)],
    }).row;
    const view = pipelineView([ingest, evidence, verify, { ...startRow(undefined, "extract", 3), usage: { ...ZERO_USAGE, costUsd: 0.5 }, model: "m" }], 2);
    expect(view).toHaveLength(10);
    expect(view.find((s) => s.step === "parse")).toMatchObject({ state: "pending", attempts: 0, badges: [] });
    expect(view.find((s) => s.step === "extract")).toMatchObject({ state: "running", costUsd: 0.5, model: "m" });
    expect(view.find((s) => s.step === "ingest")?.badges).toEqual([{ label: "deduped x2", ok: true }]);
    expect(view.find((s) => s.step === "evidence")?.badges).toEqual([{ label: "context section_retrieval", ok: true }]);
    expect(view.find((s) => s.step === "verify")?.badges).toEqual([
      { label: "evidence fail", ok: false },
      { label: "business_rules", ok: true },
    ]);
    expect(badgesFor({ ...ingest, idempotentHits: 1, contextPath: "truncated" }, 0)).toEqual([
      { label: "idempotent hit x1", ok: true },
      { label: "context truncated", ok: false },
    ]);
  });
});
