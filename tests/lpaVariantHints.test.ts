import { describe, expect, it } from "vitest";
import { CONFIG } from "../src/config";
import { DOC_TYPE_DEFS, variantInstructions } from "../src/lib/doctypes";
import { extractRequest } from "../src/lib/extract";
import { lpaRules } from "../src/lib/lpaRules";
import { FORM_VARIANTS } from "../src/lib/lpaVariant";
import { VARIANT_PROFILES, variantHint } from "../src/lib/lpaVariantProfiles";
import { recordedLlm } from "../src/lib/recorded";
import { memoryOps } from "../src/lib/stages/memory";
import { documentRun, runStages } from "../src/lib/stages/run";
import { verifyStage } from "../src/lib/stages/logic";
import { evalCase, recordedClient } from "../src/lib/evalRun";
import { loadGoldenCases } from "../src/lib/goldenLoad";

const f = (value: unknown, quote = "q") => ({
  value,
  status: value === null ? "not_found" : "found",
  evidence: value === null ? null : { quote, page: 1 },
  confidence: 0.9,
});

const step = (basis: string, start: string, end: string) => ({
  rate_pct: f(2),
  basis: f(basis),
  period_start: f(start),
  period_end: f(end),
  step_down: f(false),
});

const lpaDoc = (over: Record<string, unknown> = {}) => ({
  management_fee_schedule: [step("committed_capital", "Initial Closing", "Termination")],
  carry_pct: f(20),
  hurdle_pct: f(8),
  side_letter_fee_pct: f(null),
  mfn_clause_present: f(true),
  ...over,
});

const codes = (doc: unknown, variant?: Parameters<typeof lpaRules>[1]) => lpaRules(doc, variant).map((i) => i.code);
const cases = loadGoldenCases("fixtures/eval");

describe("variant hints", () => {
  it("gives each known variant its own hint and section map", () => {
    const hints = FORM_VARIANTS.map((v) => variantHint(v));
    expect(new Set(hints).size).toBe(FORM_VARIANTS.length);
    for (const v of FORM_VARIANTS) {
      expect(hints.every((h) => h.length > 0)).toBe(true);
      expect(VARIANT_PROFILES[v].sections.length).toBeGreaterThan(0);
      expect(VARIANT_PROFILES[v].sections.length).toBeLessThanOrEqual(CONFIG.limits.maxVariantSections);
      for (const s of VARIANT_PROFILES[v].sections) expect(variantHint(v)).toContain(s.heading);
    }
  });

  it("adds no hint for unknown or a missing variant", () => {
    expect(variantHint("unknown")).toBe("");
    expect(variantHint(undefined)).toBe("");
    expect(variantInstructions("lpa", "BASE", undefined)).toBe("BASE");
    expect(variantInstructions("lpa", "BASE", "unknown")).toBe("BASE");
  });

  it("adds no hint for a W-9", () => {
    expect(variantInstructions("w9", "BASE", "form_a")).toBe("BASE");
  });

  it("puts the hint of the variant in the extraction prompt", () => {
    for (const v of FORM_VARIANTS) {
      const def = { ...DOC_TYPE_DEFS.lpa, instructions: variantInstructions("lpa", DOC_TYPE_DEFS.lpa.instructions, v) };
      const req = extractRequest("doc", def, "lpa");
      expect(req.user).toContain(variantHint(v));
      for (const other of FORM_VARIANTS.filter((o) => o !== v)) expect(req.user).not.toContain(variantHint(other));
    }
  });

  it("sends the hint of the detected variant in the pipeline", async () => {
    for (const name of ["lpa-variant-form-a", "lpa-variant-form-c"]) {
      const c = cases.find((x) => x.name === name);
      if (!c) throw new Error(`Golden case ${name} is missing.`);
      const llm = recordedLlm({ classification: () => c.llm.classification, lpa: () => c.llm.lpa });
      await runStages(memoryOps(c.pages, llm, [], { footers: c.footers ?? [] }), name);
      const sent = llm.calls.find((r) => r.schemaName === "lpa")?.user ?? "";
      expect(sent).toContain(variantHint(c.formVariant));
    }
  });

  it("sends the base prompt when the footer is unknown", async () => {
    const c = cases.find((x) => x.name === "lpa-variant-unknown");
    if (!c) throw new Error("Golden case lpa-variant-unknown is missing.");
    const llm = recordedLlm({ classification: () => c.llm.classification, lpa: () => c.llm.lpa });
    await runStages(memoryOps(c.pages, llm, [], { footers: c.footers ?? [] }), c.name);
    expect(llm.calls.find((r) => r.schemaName === "lpa")?.user).toContain(DOC_TYPE_DEFS.lpa.instructions);
    expect(llm.calls.find((r) => r.schemaName === "lpa")?.user).not.toContain("Form layout hint");
  });
});

describe("variant verify rules", () => {
  it("raises no variant issue without a variant", () => {
    expect(codes(lpaDoc({ mfn_clause_present: f(false) }))).toEqual([]);
    expect(codes(lpaDoc(), "unknown")).toEqual([]);
  });

  it("gives the same issues for unknown as for no variant", () => {
    const docs = [
      lpaDoc({ mfn_clause_present: f(false) }),
      lpaDoc({ management_fee_schedule: [step("nav", "Initial Closing", "Termination")] }),
      lpaDoc({ management_fee_schedule: Array.from({ length: 6 }, (_, i) => step("other", `P${i}`, `P${i + 1}`)) }),
    ];
    for (const doc of docs) expect(codes(doc, "unknown")).toEqual(codes(doc));
  });

  it("flags a fee basis that the variant does not use", () => {
    const doc = lpaDoc({ management_fee_schedule: [step("nav", "Initial Closing", "Termination")] });
    expect(codes(doc, "form_b")).toEqual(["rule_variant_basis"]);
    expect(codes(doc, "form_c")).toEqual([]);
  });

  it("flags more fee periods than the variant has", () => {
    const steps = Array.from({ length: 5 }, (_, i) => step("committed_capital", `P${i}`, `P${i + 1}`));
    expect(codes(lpaDoc({ management_fee_schedule: steps }), "form_b")).toContain("rule_variant_fee_steps");
  });

  it("flags a missing MFN clause when the variant always has one", () => {
    const doc = lpaDoc({
      management_fee_schedule: [step("invested_capital", "Initial Closing", "Termination")],
      mfn_clause_present: f(false),
    });
    expect(codes(doc, "form_c")).toEqual(["rule_variant_mfn_missing"]);
    expect(codes(doc, "form_d")).toEqual(["rule_variant_mfn_missing"]);
    expect(codes(doc, "form_a")).toEqual([]);
  });

  it("gives each variant its own rules", () => {
    const doc = lpaDoc({
      mfn_clause_present: f(false),
    });
    const byVariant = FORM_VARIANTS.map((v) => codes(doc, v).join(","));
    expect(new Set(byVariant).size).toBeGreaterThan(2);
  });

  it("passes the variant to the rules in the verify stage", () => {
    const doc = lpaDoc({ mfn_clause_present: f(false) });
    const page = [{ page: 1, text: "q" }];
    expect(verifyStage("lpa", doc, page, "form_c").issues.map((i) => i.code)).toContain("rule_variant_mfn_missing");
    expect(verifyStage("lpa", doc, page).issues.map((i) => i.code)).not.toContain("rule_variant_mfn_missing");
  });

  it("uses the variant in the verify step of the pipeline", async () => {
    const c = cases.find((x) => x.name === "lpa-variant-form-c");
    if (!c) throw new Error("Golden case lpa-variant-form-c is missing.");
    const llm = recordedLlm({ classification: () => c.llm.classification, lpa: () => lpaDoc({ mfn_clause_present: f(false) }) });
    const r = documentRun(await runStages(memoryOps(c.pages, llm, [], { footers: c.footers ?? [] }), c.name));
    expect(r.issues.map((i) => i.code)).toContain("rule_variant_mfn_missing");
    expect(r.status).toBe("needs_review");
  });
});

describe("version lock and evals", () => {
  it("keeps the variant accuracy at 100 percent in the recorded evals", async () => {
    for (const c of cases.filter((x) => x.formVariant)) {
      const r = await evalCase(c, recordedClient(c));
      expect(r.predictedVariant).toBe(r.expectedVariant);
      expect(r.total.accuracy).toBe(1);
    }
  });
});
