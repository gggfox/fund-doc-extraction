import { describe, expect, it } from "vitest";
import { evalGolden, splitProblems } from "../src/lib/evalRun";
import { loadGoldenCases } from "../src/lib/goldenLoad";
import { documentRanges, missingRanges, packetStatus, pageMarker, planSplit } from "../src/lib/packet";
import { recordedLlm } from "../src/lib/recorded";
import { memoryOps } from "../src/lib/stages/memory";
import { runStages } from "../src/lib/stages/run";
import type { Page } from "../src/lib/types";

const twoDocuments: Page[] = [
  { page: 1, text: "Form W-9 (Rev. March 2024) Request for Taxpayer Identification Number." },
  { page: 2, text: "General Instructions.\nForm W-9 (Rev. 3-2024) Page 2" },
  { page: 3, text: "Limited Partnership Agreement.\nPage 1 of 2" },
  { page: 4, text: "Article 2.\nPage 2 of 2" },
];

const noModel = recordedLlm({});

describe("packet split", () => {
  it("gives 2 child jobs with the correct page ranges for a packet with 2 documents", async () => {
    const ops = memoryOps(twoDocuments, noModel);
    const out = await runStages(ops, "packet");
    expect(out).toEqual({
      kind: "packet",
      ranges: [{ start: 1, end: 2 }, { start: 3, end: 4 }],
      children: ["packet#pages-1-2", "packet#pages-3-4"],
    });
    expect(ops.state.children.map((c) => c.pages.map((p) => p.page))).toEqual([[1, 2], [3, 4]]);
    expect(ops.state.calls).toEqual(["ingest", "scan", "parse", "split"]);
    expect(noModel.calls).toHaveLength(0);
  });

  it("does not add a child twice when the split runs again", async () => {
    const ops = memoryOps(twoDocuments, noModel);
    const ranges = [{ start: 1, end: 2 }, { start: 3, end: 4 }];
    await ops.split("packet", ranges);
    const again = await ops.split("packet", ranges);
    expect(again.children).toHaveLength(2);
    expect(missingRanges([{ start: 1, end: 2 }, undefined], ranges)).toEqual([{ start: 3, end: 4 }]);
    expect(missingRanges(ranges, ranges)).toEqual([]);
  });

  it("keeps a file with one page numbering as one document", () => {
    const pages = [
      { page: 1, text: "Agreement.\nPage 1" },
      { page: 2, text: "Terms. See page 1 for the parties.\nPage 2" },
      { page: 3, text: "Signatures." },
    ];
    expect(planSplit(pages)).toEqual({ kind: "single" });
    expect(planSplit([])).toEqual({ kind: "single" });
  });

  it("reads the page number from the header or the footer", () => {
    expect(pageMarker("Page 3 of 9\nText")).toBe(3);
    expect(pageMarker("Text\n- Page 12 -")).toBe(12);
    expect(pageMarker("No number here.")).toBeNull();
    expect(pageMarker(`${"x ".repeat(200)}Page 1${" x".repeat(200)}`, 120)).toBeNull();
  });

  it("splits at each page number reset", () => {
    const pages = [1, 2, 1, 1, 2, 3].map((n, i) => ({ page: i + 1, text: `Text.\nPage ${n}` }));
    expect(documentRanges(pages)).toEqual([
      { start: 1, end: 2 },
      { start: 3, end: 3 },
      { start: 4, end: 6 },
    ]);
  });

  it("does not split above the document or page limit", () => {
    const limits = { maxDocuments: 1, maxPages: 150, markerChars: 120 };
    expect(planSplit(twoDocuments, limits)).toEqual({ kind: "over_limit", documents: 2, pages: 4 });
    expect(planSplit(twoDocuments, { ...limits, maxDocuments: 10, maxPages: 3 })).toMatchObject({ kind: "over_limit" });
  });

  it("runs a document past the limit as one document with a review issue", async () => {
    const pages = Array.from({ length: 11 }, (_, i) => ({ page: i + 1, text: `Text.\nPage 1 of 1` }));
    const llm = recordedLlm({ classification: () => ({ doc_type: "other", confidence: 0.9 }) });
    const out = await runStages(memoryOps(pages, llm), "big");
    expect(out.kind).toBe("document");
    if (out.kind !== "document") return;
    expect(out.status).toBe("needs_review");
    expect(out.issues.map((i) => i.code)).toContain("packet_over_limit");
  });
});

describe("packet status", () => {
  it("follows the children", () => {
    expect(packetStatus([])).toBe("running");
    expect(packetStatus(["classifying", "approved"])).toBe("running");
    expect(packetStatus(["needs_review", "approved"])).toBe("needs_review");
    expect(packetStatus(["approved", "rejected"])).toBe("rejected");
    expect(packetStatus(["approved", "approved"])).toBe("approved");
    expect(packetStatus(["failed", "extracting"])).toBe("failed");
    expect(packetStatus(["quarantined", "approved"])).toBe("failed");
  });
});

describe("packet golden cases", () => {
  const packets = loadGoldenCases("fixtures/eval").filter((c) => c.packet);

  it("has 2 packets in the golden set", () => {
    expect(packets.map((c) => c.name)).toEqual(["packet-lpa-letter-synthetic", "packet-w9-lpa-synthetic"]);
  });

  it.each(packets.map((c) => [c.name, c] as const))("%s splits as labeled and scores each document", async (_name, c) => {
    const { results, problems } = await evalGolden(c);
    expect(problems).toEqual([]);
    expect(results.map((r) => r.predictedType)).toEqual(c.packet?.map((p) => p.docType));
  });

  it("reports a split that does not match the labels", () => {
    const c = packets[0];
    if (!c) throw new Error("no packet case");
    const merged = { ...c, pages: c.pages.map((p) => ({ ...p, text: p.text.replace(/Page 1 of 1/, "Page 3") })) };
    expect(splitProblems(merged)).toEqual([`${c.name}: split found pages [], expected [1-2, 3-3]`]);
  });
});
