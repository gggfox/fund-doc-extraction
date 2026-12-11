import { describe, expect, it } from "vitest";
import { checkPair, compareRuns, type RunInput } from "../src/lib/compareRuns";

const f = (value: unknown, status = "found") => ({ value, status, evidence: { quote: "q", page: 1 }, confidence: 0.9 });
const run = (id: string, fields: unknown, extra: Partial<RunInput> = {}): RunInput => ({
  _id: id,
  _creationTime: 1,
  docType: "w9",
  status: "complete",
  promptVersion: "p1",
  schemaVersion: 1,
  models: { classify: "m-small", extract: "m-big" },
  fields,
  costUsd: 0.01,
  ...extra,
});

describe("compareRuns", () => {
  it("lists a prompt hash change and shows a missing hash as null", () => {
    const c = compareRuns(run("a", {}, { promptHash: "h1", schemaHash: "s1" }), run("b", {}, { promptHash: "h2" }));
    expect(c.differing).toEqual(["promptHash", "schemaHash"]);
    expect(c.b.schemaHash).toBeNull();
  });

  it("lists only the fields that differ", () => {
    const a = run("a", { name: f("Acme"), tin: f("1"), city: f("X") });
    const b = run("b", { name: f("Acme"), tin: f("2"), city: f("X", "ambiguous") });
    const c = compareRuns(a, b);
    expect(c.diffs.map((d) => [d.path, d.kind])).toEqual([["tin", "changed"], ["city", "changed"]]);
    expect(c.total).toBe(3);
    expect(c.same).toBe(1);
  });

  it("ignores a confidence change", () => {
    const a = run("a", { name: f("Acme") });
    const b = run("b", { name: { ...f("Acme"), confidence: 0.2 } });
    expect(compareRuns(a, b).diffs).toEqual([]);
  });

  it("finds fields that exist in one run only", () => {
    const c = compareRuns(run("a", { x: f(1) }), run("b", { y: f(2) }));
    expect(c.diffs.map((d) => [d.path, d.kind])).toEqual([["x", "removed"], ["y", "added"]]);
    expect(c.diffs[0]?.b).toBeNull();
  });

  it("names the versions and models that differ", () => {
    const b = run("b", {}, { promptVersion: "p2", models: { classify: "m-small", extract: "m-new" } });
    expect(compareRuns(run("a", {}), b).differing).toEqual(["promptVersion", "extractModel"]);
  });

  it("stops at the field limit and says so", () => {
    const many = Object.fromEntries(Array.from({ length: 5 }, (_, i) => [`k${i}`, f(i)]));
    const other = Object.fromEntries(Array.from({ length: 5 }, (_, i) => [`k${i}`, f(i + 10)]));
    const c = compareRuns(run("a", many), run("b", other), 3);
    expect(c.diffs).toHaveLength(3);
    expect(c.total).toBe(3);
    expect(c.truncated).toBe(true);
    expect(compareRuns(run("a", many), run("b", other), 5).truncated).toBe(false);
  });

  it("returns plain objects", () => {
    const c = compareRuns(run("a", { x: f(1) }), run("b", { x: f(2) }));
    expect(JSON.parse(JSON.stringify(c))).toEqual(c);
  });
});

describe("checkPair", () => {
  it("accepts two runs of one document", () => {
    expect(checkPair({ _id: "a", jobId: "j" }, { _id: "b", jobId: "j" })).toBeNull();
  });
  it("rejects a missing run, the same run and runs of two documents", () => {
    expect(checkPair(null, { _id: "b", jobId: "j" })).toBe("not_found");
    expect(checkPair({ _id: "a", jobId: "j" }, { _id: "a", jobId: "j" })).toBe("same_run");
    expect(checkPair({ _id: "a", jobId: "j" }, { _id: "b", jobId: "k" })).toBe("different_documents");
  });
});
