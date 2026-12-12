import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { parseManifest, SAMPLE_LIMITS } from "../scripts/samplesManifest";
import { checkLabelQuotes, loadLabelFiles } from "../src/lib/goldenLoad";
import { parsePdf } from "../src/lib/parse";

const root = join(import.meta.dirname, "..");
const edgar = join(root, "fixtures", "local", "edgar");
const have = existsSync(join(edgar, "labels"));

describe("EDGAR sample set", () => {
  it("lists the source URL of each sample in a committed manifest", () => {
    const m = parseManifest(JSON.parse(readFileSync(join(root, "fixtures", "edgar.manifest.json"), "utf8")));
    expect(m.samples.length).toBeLessThanOrEqual(SAMPLE_LIMITS.maxFiles);
  });

  it.skipIf(!have)("has quotes that are on the labeled page, and a manifest entry for each label file", async () => {
    const names = parseManifest(JSON.parse(readFileSync(join(root, "fixtures", "edgar.manifest.json"), "utf8"))).samples.map((s) => s.name);
    const files = loadLabelFiles(join(edgar, "labels"));
    expect(files.map((f) => f.sample).sort()).toEqual([...names].sort());
    for (const f of files) {
      expect(f.formVariant).toBe("unknown");
      const pages = await parsePdf(new Uint8Array(readFileSync(join(edgar, "pdf", `${f.sample}.pdf`))));
      expect(checkLabelQuotes(f.labels, pages), f.sample).toEqual([]);
    }
  }, 120_000);
});
