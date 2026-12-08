import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { parseManifest, SAMPLE_LIMITS } from "../scripts/samplesManifest";

const ok = {
  name: "lpa-one",
  url: "https://www.sec.gov/Archives/edgar/data/1/a.htm",
  docType: "lpa",
  notes: "A note.",
};

describe("samples manifest", () => {
  it("accepts the committed manifest", () => {
    const raw = JSON.parse(readFileSync(join(import.meta.dirname, "..", "fixtures", "samples.manifest.json"), "utf8"));
    expect(parseManifest(raw).samples.length).toBeLessThanOrEqual(SAMPLE_LIMITS.maxFiles);
  });

  it("accepts one valid sample", () => {
    expect(parseManifest({ samples: [ok] }).samples).toHaveLength(1);
  });

  it.each([
    ["http url", { ...ok, url: "http://www.sec.gov/a.htm" }],
    ["host not allowed", { ...ok, url: "https://example.com/a.htm" }],
    ["bad doc type", { ...ok, docType: "memo" }],
    ["bad name", { ...ok, name: "../evil" }],
    ["missing notes", { name: ok.name, url: ok.url, docType: ok.docType }],
  ])("rejects %s", (_label, sample) => {
    expect(() => parseManifest({ samples: [sample] })).toThrow();
  });

  it("rejects duplicate names", () => {
    expect(() => parseManifest({ samples: [ok, ok] })).toThrow(/unique/);
  });

  it("rejects an empty list", () => {
    expect(() => parseManifest({ samples: [] })).toThrow();
  });

  it("rejects more files than the limit", () => {
    const many = Array.from({ length: SAMPLE_LIMITS.maxFiles + 1 }, (_, i) => ({ ...ok, name: `lpa-${i}` }));
    expect(() => parseManifest({ samples: many })).toThrow();
  });
});
