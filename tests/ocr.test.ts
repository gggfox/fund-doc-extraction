import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { CONFIG } from "../src/config";
import { parseWithDocling } from "../src/lib/docling";
import { ocrIssues, ocrSummary } from "../src/lib/ocr";
import { hasTextLayer, markScanned, parsePdf } from "../src/lib/parse";
import { reviewStatus } from "../src/lib/review";

const cfg = { url: "https://docling.example.test", token: "t".repeat(32) };
const scan = () => new Uint8Array(readFileSync("services/docling/tests/scanned.pdf"));
const fw9 = () => new Uint8Array(readFileSync("fixtures/fw9.pdf"));
const bytes = new Uint8Array([37, 80, 68, 70]);
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const { minOcrConfidence } = CONFIG.thresholds;

describe("text layer detection", () => {
  it("treats blank and tiny text as no text layer", () => {
    expect(hasTextLayer("")).toBe(false);
    expect(hasTextLayer("  \n 1 ")).toBe(false);
    expect(hasTextLayer("Form W-9")).toBe(true);
  });

  it("marks only the pages without text", () => {
    const pages = markScanned([{ page: 1, text: "Hello world" }, { page: 2, text: " " }]);
    expect(pages).toEqual([{ page: 1, text: "Hello world" }, { page: 2, text: " ", scanned: true }]);
  });

  it("finds the scanned page of a real image-only PDF and no scanned page in fw9", async () => {
    expect((await parsePdf(scan())).map((p) => p.scanned)).toEqual([true]);
    expect((await parsePdf(fw9())).some((p) => p.scanned)).toBe(false);
  });
});

describe("OCR issues", () => {
  const page = (n: number, ocrConfidence?: number) => ({ page: n, text: "x", scanned: true, ...(ocrConfidence === undefined ? {} : { ocrConfidence }) });

  it("gives no issue for a page with a text layer or good confidence", () => {
    expect(ocrIssues([{ page: 1, text: "Hello world" }, page(2, minOcrConfidence)], true)).toEqual([]);
  });

  it("routes a page below the threshold to needs_review", () => {
    const issues = ocrIssues([page(1, 0.5)], true);
    expect(issues.map((i) => [i.path, i.code])).toEqual([["page_1", "low_ocr_confidence"]]);
    expect(reviewStatus(issues)).toBe("needs_review");
  });

  it("flags a scanned page with no score", () => {
    expect(ocrIssues([page(1)], true)[0]?.code).toBe("ocr_confidence_missing");
  });

  it("flags a scanned page when no OCR service is set up", () => {
    expect(ocrIssues([page(1, 0.99)], false)[0]?.code).toBe("ocr_unavailable");
  });

  it("limits the issue list", () => {
    const pages = Array.from({ length: CONFIG.limits.maxOcrIssuePages + 5 }, (_, i) => page(i + 1, 0.1));
    const issues = ocrIssues(pages, true);
    expect(issues).toHaveLength(CONFIG.limits.maxOcrIssuePages + 1);
    expect(issues.at(-1)?.code).toBe("ocr_more_pages");
  });

  it("summarizes the outcome for the wide event", () => {
    expect(ocrSummary([{ page: 1, text: "Hello world" }, page(2, 0.5), page(3, 0.9)], true)).toEqual({
      scanned_pages: 2,
      low_confidence_pages: 1,
      min_confidence: 0.5,
      mean_confidence: 0.7,
      engine: "docling",
    });
    expect(ocrSummary([{ page: 1, text: "Hello world" }], true)).toMatchObject({ scanned_pages: 0, min_confidence: null, mean_confidence: null });
  });
});

describe("Docling client with a mocked service", () => {
  it("reads the scanned flag and OCR confidence for each page", async () => {
    const body = {
      pages: [
        { page: 1, text: "typed", scanned: false, ocr_confidence: null, items: [] },
        { page: 2, text: "scanned", scanned: true, ocr_confidence: 0.91, items: [] },
        { page: 3, text: "", scanned: true, ocr_confidence: null, items: [] },
      ],
    };
    const { pages } = await parseWithDocling(bytes, cfg, vi.fn().mockResolvedValue(json(body)));
    expect(pages).toEqual([
      { page: 1, text: "typed" },
      { page: 2, text: "scanned", scanned: true, ocrConfidence: 0.91 },
      { page: 3, text: "", scanned: true },
    ]);
    expect(ocrIssues(pages, true).map((i) => [i.path, i.code])).toEqual([["page_3", "ocr_confidence_missing"]]);
  });

  it("rejects a response with more scanned pages than the OCR limit", async () => {
    const pages = Array.from({ length: CONFIG.limits.maxOcrPages + 1 }, (_, i) => ({ page: i + 1, text: "", scanned: true, ocr_confidence: 0.9, items: [] }));
    await expect(parseWithDocling(bytes, cfg, vi.fn().mockResolvedValue(json({ pages })))).rejects.toThrow("OCR limit");
  });

  it("rejects a confidence outside 0 to 1", async () => {
    const body = { pages: [{ page: 1, text: "", scanned: true, ocr_confidence: 7, items: [] }] };
    await expect(parseWithDocling(bytes, cfg, vi.fn().mockResolvedValue(json(body)))).rejects.toThrow("unexpected response");
  });
});
