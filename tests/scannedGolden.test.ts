import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { CONFIG } from "../src/config";
import { evalGolden } from "../src/lib/evalRun";
import { loadGoldenCases } from "../src/lib/goldenLoad";
import { parsePdf } from "../src/lib/parse";

const dir = join(import.meta.dirname, "..", "fixtures", "eval");
const scanned = loadGoldenCases(dir).filter((c) => c.pages.some((p) => p.scanned));

describe("scanned golden samples", () => {
  it("has at least 2 scanned samples", () => {
    expect(scanned.length).toBeGreaterThanOrEqual(2);
  });

  it("backs each sample with a PDF that has no text layer", async () => {
    for (const c of scanned) {
      expect(c.pdf, c.name).toBeDefined();
      const pages = await parsePdf(new Uint8Array(readFileSync(join(dir, c.pdf ?? ""))));
      expect(pages.every((p) => p.scanned === true), c.name).toBe(true);
      expect(pages.length, c.name).toBe(c.pages.length);
    }
  });

  it("reports OCR confidence and sends a low confidence page to review", async () => {
    const results = await Promise.all(scanned.map(async (c) => (await evalGolden(c)).results[0]));
    for (const r of results) {
      expect(r?.ocr?.scanned_pages, r?.name).toBeGreaterThan(0);
      expect(r?.statusOk, r?.name).toBe(true);
    }
    const low = results.filter((r) => (r?.ocr?.min_confidence ?? 1) < CONFIG.thresholds.minOcrConfidence);
    expect(low.length).toBeGreaterThan(0);
    for (const r of low) expect(r?.issueCodes).toContain("low_ocr_confidence");
  });
});
