import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { DOC_TYPE_DEFS } from "../src/lib/doctypes";
import { evalCase } from "../src/lib/evalRun";
import { loadLocalCases, localSources } from "../src/lib/goldenLoad";
import { UNKNOWN_VARIANT_CODE } from "../src/lib/lpaVariant";
import { recordedLlm } from "../src/lib/recorded";
import type { Page } from "../src/lib/types";

const field = (value: unknown, quote = "q") => ({
  value,
  status: value === null ? "not_found" : "found",
  evidence: value === null ? null : { quote, page: 1 },
  confidence: 0.9,
});

const PAGE_TEXT = "The Partnership pays the General Partner a carried interest of 20% of net profits.";
const pages: Page[] = [{ page: 1, text: PAGE_TEXT }];
const label = (sample: string, extra: Record<string, unknown> = {}) => ({
  sample,
  docType: "lpa",
  ...extra,
  labels: [{ path: "carry_pct", status: "found", value: 20, quote: PAGE_TEXT, page: 1, verified: false }],
});

let root = "";
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "local-cases-"));
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

function put(dir: string[], name: string, body: string): void {
  mkdirSync(join(root, ...dir), { recursive: true });
  writeFileSync(join(root, ...dir, name), body);
}

const ok = async () => pages;
const same = async (_sample: string, labels: Parameters<Parameters<typeof loadLocalCases>[2]>[1]) => labels;

describe("local cases", () => {
  it("reads the label files and PDFs of the EDGAR layout", async () => {
    put(["fixtures", "local", "edgar", "labels"], "a.json", JSON.stringify(label("a", { formVariant: "unknown" })));
    put(["fixtures", "local", "edgar", "pdf"], "a.pdf", "x");
    const r = await loadLocalCases(localSources(root), ok, same);
    expect(r.skipped).toEqual([]);
    expect(r.warnings).toEqual([]);
    expect(r.cases.map((c) => [c.name, c.formVariant, c.footers])).toEqual([["a", "unknown", []]]);
  });

  it("ignores a layout that has no label folder", async () => {
    const r = await loadLocalCases(localSources(root), ok, same);
    expect(r).toEqual({ cases: [], skipped: [], warnings: [] });
  });

  it("skips a PDF that is missing", async () => {
    put(["fixtures", "labels"], "b.json", JSON.stringify(label("b")));
    const r = await loadLocalCases(localSources(root), ok, same);
    expect(r.skipped).toEqual([{ sample: "b", reason: "the PDF is missing" }]);
  });

  it("skips a PDF over the page limit and does not stop the other samples", async () => {
    put(["fixtures", "local", "edgar", "labels"], "big.json", JSON.stringify(label("big")));
    put(["fixtures", "local", "edgar", "labels"], "small.json", JSON.stringify(label("small")));
    put(["fixtures", "local", "edgar", "pdf"], "big.pdf", "x");
    put(["fixtures", "local", "edgar", "pdf"], "small.pdf", "xx");
    const parse = async (data: Uint8Array) => {
      if (data.length === 1) throw new Error("PDF has 171 pages. Limit is 150.");
      return pages;
    };
    const r = await loadLocalCases(localSources(root), parse, same);
    expect(r.skipped).toEqual([{ sample: "big", reason: "PDF has 171 pages. Limit is 150." }]);
    expect(r.cases.map((c) => c.name)).toEqual(["small"]);
  });

  it("warns when a quote is not on its page", async () => {
    const bad = { ...label("c"), labels: [{ path: "carry_pct", status: "found", value: 20, quote: "This text is not in the document.", page: 1 }] };
    put(["fixtures", "local", "edgar", "labels"], "c.json", JSON.stringify(bad));
    put(["fixtures", "local", "edgar", "pdf"], "c.pdf", "x");
    const r = await loadLocalCases(localSources(root), ok, same);
    expect(r.warnings).toEqual(["c carry_pct: quote is not on page 1"]);
  });
});

describe("unknown variant in the local pipeline", () => {
  it("detects unknown, sends the base prompt and flags the document", async () => {
    put(["fixtures", "local", "edgar", "labels"], "d.json", JSON.stringify(label("d", { formVariant: "unknown" })));
    put(["fixtures", "local", "edgar", "pdf"], "d.pdf", "x");
    const [c] = (await loadLocalCases(localSources(root), ok, same)).cases;
    if (!c) throw new Error("The case is missing.");
    const llm = recordedLlm({
      classification: () => ({ doc_type: "lpa", confidence: 0.95 }),
      lpa: () => ({
        management_fee_schedule: [],
        carry_pct: field(20, PAGE_TEXT),
        hurdle_pct: field(null),
        side_letter_fee_pct: field(null),
        mfn_clause_present: field(null),
      }),
    });
    const r = await evalCase(c, llm);
    expect(r.predictedVariant).toBe("unknown");
    expect(r.expectedVariant).toBe("unknown");
    expect(r.issueCodes).toContain(UNKNOWN_VARIANT_CODE);
    expect(r.issueCodes.filter((code) => code.startsWith("rule_variant"))).toEqual([]);
    const sent = llm.calls.find((x) => x.schemaName === "lpa")?.user ?? "";
    expect(sent).toContain(DOC_TYPE_DEFS.lpa.instructions);
    expect(sent).not.toContain("Form layout hint");
    expect(r.perField["carry_pct"]?.correct).toBe(1);
  });
});
