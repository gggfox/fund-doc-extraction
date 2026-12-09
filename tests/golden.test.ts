import { describe, expect, it } from "vitest";
import { CONFIG } from "../src/config";
import {
  assertRemovable,
  authorizeImport,
  candidatesFromFields,
  cleanReviewer,
  exportLabelFiles,
  labelFileName,
  mergeEvalLabels,
  planAdd,
  planImport,
  rowKey,
  sampleKeyForSha,
  verifyChange,
  type Candidate,
  type GoldenRow,
} from "../src/lib/golden";
import { loadLabelFiles } from "../src/lib/goldenLoad";
import { GoldenCaseSchema, LabelFileSchema, type LabelFile } from "../src/lib/labels";

const cand = (path: string, extra: Partial<Candidate> = {}): Candidate => ({ path, status: "found", value: 1, page: 1, quote: "q", ...extra });
const row = (path: string, extra: Partial<GoldenRow> = {}): GoldenRow => ({
  sample: "s1",
  docType: "lpa",
  path,
  status: "found",
  value: 5,
  page: 2,
  quote: "five percent",
  verified: true,
  verifiedBy: "Ana",
  verifiedAt: 1,
  createdBy: "Ana",
  createdAt: 0,
  ...extra,
});

describe("mutation rules: auth", () => {
  it("needs a reviewer name", () => {
    expect(() => cleanReviewer("   ")).toThrow(/name/);
    expect(() => cleanReviewer("a".repeat(CONFIG.limits.maxReviewerChars + 1))).toThrow(/longer/);
    expect(() => cleanReviewer("bad\u0007name")).toThrow(/control/);
    expect(cleanReviewer("  Ana   Perez ")).toBe("Ana Perez");
  });

  it("checks the import token", () => {
    expect(() => authorizeImport("x", undefined)).toThrow(/not set/);
    expect(() => authorizeImport("wrong", "right-token-value")).toThrow(/Invalid/);
    expect(() => authorizeImport("right-token-value", "right-token-value")).not.toThrow();
  });

  it("stamps who and when on verify, and clears both on unverify", () => {
    expect(verifyChange({ verified: false }, true, " Ana ", 99)).toEqual({ verified: true, verifiedBy: "Ana", verifiedAt: 99 });
    expect(() => verifyChange({ verified: false }, true, "", 99)).toThrow();
    expect(verifyChange({ verified: true }, false, "Ana", 99)).toEqual({ verified: false });
    expect(verifyChange({ verified: true }, true, "Ana", 99)).toBeNull();
  });

  it("does not delete a verified label", () => {
    expect(() => assertRemovable({ verified: true })).toThrow();
    expect(() => assertRemovable({ verified: false })).not.toThrow();
  });
});

describe("mutation rules: limits", () => {
  it("rejects a quote over the limit", () => {
    const long = cand("a", { quote: "x".repeat(CONFIG.limits.maxGoldenQuoteChars + 1) });
    expect(planAdd([], [long]).skipped).toEqual([{ path: "a", reason: "invalid" }]);
    expect(planAdd([], [cand("a", { quote: "x".repeat(CONFIG.limits.maxGoldenQuoteChars) })]).insert).toHaveLength(1);
  });

  it("rejects too many labels in one call", () => {
    const many = Array.from({ length: CONFIG.limits.listGoldenLabels + 1 }, (_, i) => cand(`p${i}`));
    expect(() => planAdd([], many)).toThrow(/at most/);
  });

  it("stops at the per-sample limit", () => {
    const existing = Array.from({ length: CONFIG.limits.maxGoldenPerSample }, (_, i) => ({ id: `i${i}`, path: `e${i}`, verified: false }));
    expect(planAdd(existing, [cand("new")]).skipped).toEqual([{ path: "new", reason: "limit" }]);
    expect(planAdd(existing, [cand("e0")]).update).toHaveLength(1);
  });

  it("never overwrites a verified label", () => {
    const plan = planAdd([{ id: "i1", path: "a", verified: true }], [cand("a")]);
    expect(plan).toEqual({ insert: [], update: [], skipped: [{ path: "a", reason: "verified" }] });
  });

  it("updates a draft in place", () => {
    expect(planAdd([{ id: "i1", path: "a", verified: false }], [cand("a", { value: 2 })]).update[0]?.id).toBe("i1");
  });

  it("caps an import", () => {
    const files: LabelFile[] = [{ sample: "s", docType: "lpa", labels: Array.from({ length: CONFIG.limits.maxGoldenImport + 1 }, (_, i) => ({ path: `p${i}`, status: "not_found" as const })) }];
    expect(() => planImport(files, new Set())).toThrow(/at most/);
  });
});

describe("candidates from review fields", () => {
  const fields = {
    a: { value: 5, status: "found", evidence: { quote: "5%", page: 3 }, confidence: 0.9 },
    b: { value: null, status: "not_found", evidence: null, confidence: 0.2 },
    c: { value: 1, status: "found", evidence: null, confidence: 0.5 },
  };
  it("takes value, page and quote from the stored fields", () => {
    const r = candidatesFromFields(fields, ["a", "b", "c", "zz", "a"]);
    expect(r.candidates).toEqual([
      { path: "a", status: "found", value: 5, page: 3, quote: "5%" },
      { path: "b", status: "not_found", value: null },
    ]);
    expect(r.skipped).toEqual([
      { path: "c", reason: "no_evidence" },
      { path: "zz", reason: "invalid" },
    ]);
  });
  it("makes a stable sample key from the file hash", () => {
    expect(sampleKeyForSha("abcdef0123456789ffff")).toBe("doc-abcdef0123456789");
  });
});

describe("import idempotency", () => {
  const files = loadLabelFiles("fixtures/labels");
  it("imports every draft once and nothing the second time", () => {
    const first = planImport(files, new Set());
    const total = files.reduce((n, f) => n + f.labels.length, 0);
    expect(first.insert).toHaveLength(total);
    const keys = new Set(first.insert.map((r) => rowKey(r.sample, r.path)));
    expect(planImport(files, keys)).toEqual({ insert: [], skipped: total });
  });
  it("ignores a repeated path inside one import", () => {
    const f: LabelFile = { sample: "s", docType: "w9", labels: [{ path: "a", status: "not_found" }, { path: "a", status: "not_found" }] };
    expect(planImport([f], new Set()).insert).toHaveLength(1);
  });
});

describe("export format", () => {
  const rows = [row("b"), row("a"), row("c", { verified: false })];
  it("writes only verified labels and passes the label schema", () => {
    const [file, ...rest] = exportLabelFiles(rows, []);
    expect(rest).toHaveLength(0);
    expect(file?.labels.map((l) => l.path)).toEqual(["a", "b"]);
    expect(file?.labels.every((l) => l.verified === true)).toBe(true);
    expect(LabelFileSchema.safeParse(file).success).toBe(true);
  });
  it("keeps draft labels of the file and replaces a verified path", () => {
    const existing: LabelFile = { sample: "s1", docType: "lpa", note: "n", labels: [{ path: "a", status: "not_found", verified: false }, { path: "z", status: "not_found", verified: false }] };
    const [file] = exportLabelFiles([row("a")], [existing]);
    expect(file?.note).toBe("n");
    expect(file?.labels.map((l) => [l.path, l.verified])).toEqual([["a", true], ["z", false]]);
  });
  it("gives an eval case schema the exported labels", () => {
    const [file] = exportLabelFiles(rows, []);
    const parsed = GoldenCaseSchema.safeParse({ name: "s1", pages: [{ page: 1, text: "t" }], llm: {}, labels: file?.labels });
    expect(parsed.success).toBe(true);
  });
  it("returns nothing without verified labels and builds safe file names", () => {
    expect(exportLabelFiles([row("a", { verified: false })], [])).toEqual([]);
    expect(labelFileName("../x y")).toBe("---x-y.json");
  });
});

describe("eval label source", () => {
  const fileLabels = [{ path: "a", status: "not_found" as const, verified: false }];
  it("falls back to the file labels without verified rows", () => {
    expect(mergeEvalLabels(fileLabels, [])).toBe(fileLabels);
    expect(mergeEvalLabels(fileLabels, [row("a", { verified: false })])).toBe(fileLabels);
  });
  it("uses only verified Convex labels when they exist", () => {
    const labels = mergeEvalLabels(fileLabels, [row("b"), row("c", { verified: false })]);
    expect(labels.map((l) => l.path)).toEqual(["b"]);
    expect(labels[0]?.verified).toBe(true);
  });
});
