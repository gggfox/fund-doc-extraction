import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { classify } from "../src/lib/classify";
import { extract, ExtractionError } from "../src/lib/extract";
import { DOC_TYPE_DEFS } from "../src/lib/doctypes";
import { evalCase, recordedClient, type GoldenCase } from "../src/lib/evalRun";
import { openRouterClient } from "../src/lib/llm";
import { parsePdf } from "../src/lib/parse";
import { runPipeline } from "../src/lib/pipeline";
import { recordedLlm } from "../src/lib/recorded";
import { quoteSimilarity } from "../src/lib/verify";

const context = "[Page 1]\nplaceholder";
const golden = JSON.parse(readFileSync("fixtures/eval/w9-filled.json", "utf8")) as GoldenCase;

describe("pipeline", () => {
  it("completes a clean W-9", async () => {
    const r = await runPipeline(golden.pages, recordedClient(golden));
    expect(r.status).toBe("complete");
    expect(r.issues).toEqual([]);
  });

  it("flags needs_review when a quote is not on the page", async () => {
    const bad = structuredClone(golden.llm.w9) as any;
    bad.name.evidence.quote = "Name of entity/individual: John Invented";
    const llm = recordedLlm({ classification: () => golden.llm.classification, w9: () => bad });
    const r = await runPipeline(golden.pages, llm);
    expect(r.status).toBe("needs_review");
    expect(r.issues.map((i) => i.code)).toContain("quote_not_on_page");
  });

  it("flags unsigned forms through the business rule hook", async () => {
    const bad = structuredClone(golden.llm.w9) as any;
    bad.signed.value = false;
    const llm = recordedLlm({ classification: () => golden.llm.classification, w9: () => bad });
    const r = await runPipeline(golden.pages, llm);
    expect(r.issues.map((i) => i.code)).toContain("rule_unsigned");
  });

  it("sends unsupported types and stubs to review without extraction", async () => {
    const llm = recordedLlm({ classification: () => ({ doc_type: "other", confidence: 0.9 }) });
    const r = await runPipeline(golden.pages, llm);
    expect(r.status).toBe("needs_review");
    expect(llm.calls).toHaveLength(1);
    const lpa = recordedLlm({ classification: () => ({ doc_type: "lpa", confidence: 0.9 }) });
    expect((await runPipeline(golden.pages, lpa)).issues[0]?.code).toBe("extractor_not_implemented");
  });

  it("flags low classification confidence", async () => {
    const llm = recordedLlm({
      classification: () => ({ doc_type: "w9", confidence: 0.3 }),
      w9: () => golden.llm.w9,
    });
    const r = await runPipeline(golden.pages, llm);
    expect(r.issues.map((i) => i.code)).toContain("low_classify_confidence");
  });

  it("scores the golden case at 100%", async () => {
    const r = await evalCase(golden);
    expect(r.total.precision).toBe(1);
    expect(r.total.recall).toBe(1);
  });
});

describe("extract retry", () => {
  it("retries once with the validation error, then succeeds", async () => {
    let n = 0;
    const llm = recordedLlm({ w9: () => (++n === 1 ? { name: 1 } : golden.llm.w9) });
    await extract(context, llm, DOC_TYPE_DEFS.w9, "w9");
    expect(llm.calls).toHaveLength(2);
    expect(llm.calls[1]!.user).toContain("failed validation");
  });

  it("gives up after one retry", async () => {
    const llm = recordedLlm({ w9: () => "not json" });
    await expect(extract(context, llm, DOC_TYPE_DEFS.w9, "w9")).rejects.toThrow(ExtractionError);
    expect(llm.calls).toHaveLength(2);
  });
});

describe("classify", () => {
  it("validates the model output", async () => {
    const llm = recordedLlm({ classification: () => ({ doc_type: "w9", confidence: 0.9 }) });
    expect((await classify(golden.pages, llm)).classification.doc_type).toBe("w9");
    const bad = recordedLlm({ classification: () => ({ doc_type: "invoice", confidence: 0.9 }) });
    await expect(classify(golden.pages, bad)).rejects.toThrow();
  });
});

describe("quoteSimilarity", () => {
  const page = "Name of entity/individual:   Jane\nExample and more text here";
  it("ignores whitespace and case", () => {
    expect(quoteSimilarity("name of entity/individual: jane example", page)).toBe(1);
  });
  it("accepts a small typo and rejects a different quote", () => {
    expect(quoteSimilarity("Name of entity/individual: Jane Exampel", page)).toBeGreaterThan(0.9);
    expect(quoteSimilarity("Totally different sentence about fees", page)).toBeLessThan(0.9);
  });
});

describe("parsePdf", () => {
  it("reads the blank IRS W-9 text per page", async () => {
    const pages = await parsePdf(new Uint8Array(readFileSync("fixtures/fw9.pdf")));
    expect(pages.length).toBeGreaterThan(1);
    expect(pages[0]!.page).toBe(1);
    expect(pages[0]!.text).toContain("Request for Taxpayer");
  });
});

describe("openRouterClient", () => {
  it("sends a json_schema request and retries 429 within the limit", async () => {
    const calls: unknown[] = [];
    const fake = (async (_u: unknown, init: RequestInit) => {
      calls.push(JSON.parse(init.body as string));
      return calls.length === 1
        ? new Response("", { status: 429 })
        : new Response(JSON.stringify({ choices: [{ message: { content: "{}" } }] }), { status: 200 });
    }) as unknown as typeof fetch;
    const client = openRouterClient("test-key", fake);
    const out = await client.completeJson({ model: "m", system: "s", user: "u", schemaName: "x", jsonSchema: {} });
    expect(out.text).toBe("{}");
    expect(out.usage.promptTokens).toBe(0);
    expect(calls).toHaveLength(2);
    expect((calls[0] as any).response_format.json_schema.strict).toBe(true);
  }, 10_000);
});
