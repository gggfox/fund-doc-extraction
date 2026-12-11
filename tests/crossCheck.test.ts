import { describe, expect, it } from "vitest";
import { CONFIG } from "../src/config";
import { compareDocs, valuesAgree } from "../src/lib/crossCheck";
import { memoryOps } from "../src/lib/stages/memory";
import { documentRun, runStages } from "../src/lib/stages/run";
import { isRecord } from "../src/lib/isRecord";
import { recordedLlm } from "../src/lib/recorded";
import { recordedClient } from "../src/lib/evalRun";
import { w9Golden } from "./support";

const golden = w9Golden();
const field = (value: unknown) => ({ value, status: "found", evidence: { quote: "q", page: 1 }, confidence: 0.9 });
const checkModel = CONFIG.crossCheck.model;

function twoModels(second: (doc: Record<string, unknown>) => unknown) {
  const base = golden.llm.w9;
  const handlers = {
    classification: () => golden.llm.classification,
    w9: (req: { model: string }) => (req.model === checkModel ? second(isRecord(base) ? structuredClone(base) : {}) : base),
  };
  return recordedLlm(handlers);
}

describe("valuesAgree", () => {
  it("ignores case, spacing and number noise", () => {
    expect(valuesAgree("Acme  Inc", " acme inc")).toBe(true);
    expect(valuesAgree(2, 2.0000000000001)).toBe(true);
    expect(valuesAgree(null, null)).toBe(true);
  });

  it("flags different values", () => {
    expect(valuesAgree("Acme", "Acme LLC")).toBe(false);
    expect(valuesAgree(2, 20)).toBe(false);
    expect(valuesAgree("x", null)).toBe(false);
    expect(valuesAgree(true, false)).toBe(false);
  });
});

describe("compareDocs", () => {
  it("reports model_disagreement only for the paths in scope", () => {
    const a = { name: field("Acme"), signed: field(true), address: field("1 Main St") };
    const b = { name: field("Acme"), signed: field(false), address: field("2 Main St") };
    const issues = compareDocs(a, b, ["name", "signed"]);
    expect(issues.map((i) => [i.path, i.code])).toEqual([["signed", "model_disagreement"]]);
  });

  it("treats not_found as null", () => {
    const a = { name: { ...field(null), status: "not_found" } };
    const b = { name: field("Acme") };
    expect(compareDocs(a, b, ["name"])).toHaveLength(1);
    expect(compareDocs(a, a, ["name"])).toEqual([]);
  });

  it("does not put field values in the message", () => {
    const [issue] = compareDocs({ name: field("Secret Name") }, { name: field("Other Name") }, ["name"]);
    expect(issue?.message).not.toContain("Secret");
    expect(issue?.message).not.toContain("Other");
  });
});

describe("two-model check in the pipeline", () => {
  it("keeps the run complete when both models give the same answer", async () => {
    const llm = recordedClient(golden);
    const ops = memoryOps(golden.pages, llm);
    const r = documentRun(await runStages(ops, "j"));
    expect(r.status).toBe("complete");
    expect(r.issues.map((i) => i.code)).not.toContain("model_disagreement");
  });

  it("sends the document to review when two recorded answers differ", async () => {
    const llm = twoModels((doc) => ({ ...doc, signed: field(false) }));
    const ops = memoryOps(golden.pages, llm);
    const r = documentRun(await runStages(ops, "j"));
    expect(r.status).toBe("needs_review");
    expect(r.issues.filter((i) => i.code === "model_disagreement").map((i) => i.path)).toEqual(["signed"]);
    expect(llm.calls.map((c) => c.model)).toContain(checkModel);
  });

  it("ignores a difference in a field that is not in scope", async () => {
    const llm = twoModels((doc) => ({ ...doc, address: field("Another street 9") }));
    const r = documentRun(await runStages(memoryOps(golden.pages, llm), "j"));
    expect(r.issues.map((i) => i.code)).not.toContain("model_disagreement");
  });

  it("counts the second call in the cost of the document", async () => {
    const ops = memoryOps(golden.pages, twoModels((d) => d));
    await runStages(ops, "j");
    expect(ops.state.usage.costUsd).toBeCloseTo(0.003, 6);
  });

  it("skips the second call and flags the run when the cost limit is reached", async () => {
    const llm = twoModels((d) => d);
    const ops = memoryOps(golden.pages, llm);
    const verify = ops.verify.bind(ops);
    ops.verify = async (id, input) => {
      ops.state.usage = { ...ops.state.usage, costUsd: CONFIG.limits.maxCostUsdPerDoc };
      return verify(id, input);
    };
    const r = documentRun(await runStages(ops, "j"));
    expect(llm.calls.map((c) => c.model)).not.toContain(checkModel);
    expect(r.status).toBe("needs_review");
    expect(r.issues.map((i) => i.code)).toContain("cross_check_skipped");
  });

  it("flags the run when the second model gives an invalid answer", async () => {
    const llm = twoModels(() => ({ nonsense: true }));
    const r = documentRun(await runStages(memoryOps(golden.pages, llm), "j"));
    expect(r.issues.map((i) => i.code)).toContain("cross_check_failed");
    expect(r.status).toBe("needs_review");
  });
});
