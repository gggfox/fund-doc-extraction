import { describe, expect, it } from "vitest";
import { evalCase, recordedClient, type GoldenCase } from "../src/lib/evalRun";
import { loadGoldenCases } from "../src/lib/goldenLoad";
import { memoryOps } from "../src/lib/stages/memory";
import { documentRun, runStages } from "../src/lib/stages/run";
import { w9Golden } from "./support";

const cases = loadGoldenCases("fixtures/eval");
const named = (name: string): GoldenCase => {
  const found = cases.find((c) => c.name === name);
  if (!found) throw new Error(`Golden case ${name} is missing.`);
  return found;
};
const run = async (c: GoldenCase) =>
  documentRun(await runStages(memoryOps(c.pages, recordedClient(c), [], c.footers ? { footers: c.footers } : {}), c.name));

describe("form variant in the pipeline", () => {
  it.each([
    ["lpa-variant-form-a", "form_a"],
    ["lpa-variant-form-b", "form_b"],
    ["lpa-variant-form-c", "form_c"],
    ["lpa-variant-form-d", "form_d"],
  ] as const)("sets %s and raises no variant issue", async (name, variant) => {
    const r = await run(named(name));
    expect(r.formVariant).toBe(variant);
    expect(r.issues.map((i) => i.code)).not.toContain("unknown_form_variant");
  });

  it("routes an LPA with an unknown footer to review", async () => {
    const r = await run(named("lpa-variant-unknown"));
    expect(r.formVariant).toBe("unknown");
    expect(r.status).toBe("needs_review");
    expect(r.issues.find((i) => i.code === "unknown_form_variant")?.path).toBe("form_variant");
  });

  it("does not check the variant when the parse gave no footers", async () => {
    const r = await run(named("lpa-terms-not-stated"));
    expect(r.formVariant).toBeUndefined();
    expect(r.issues.map((i) => i.code)).not.toContain("unknown_form_variant");
  });

  it("does not check the variant for a W-9", async () => {
    const c = w9Golden();
    const r = await run({ ...c, footers: [{ page: 1, text: "Form W-9" }] });
    expect(r.formVariant).toBeUndefined();
    expect(r.issues.map((i) => i.code)).not.toContain("unknown_form_variant");
  });

  it("reports the expected and the detected variant in the eval result", async () => {
    const r = await evalCase(named("lpa-variant-form-b"));
    expect(r.expectedVariant).toBe("form_b");
    expect(r.predictedVariant).toBe("form_b");
  });
});
