import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { CONFIG } from "../src/config";
import { parseWithDocling } from "../src/lib/docling";
import { cleanLayout } from "../src/lib/layout";
import { blocksOfPages, findEvidenceBox, layoutPage, sheetOf, storedPages } from "../src/lib/pageLayout";
import type { Block } from "../src/lib/types";
import { PageView } from "../src/ui/PageView";
import fixture from "./fixtures/docling-two-page-table.json";

const cfg = { url: "https://docling.example.test", token: "t".repeat(32) };
const bytes = new Uint8Array([37, 80, 68, 70]);
const respond = (body: unknown) => vi.fn().mockResolvedValue(new Response(JSON.stringify(body), { status: 200 }));

async function parsed() {
  return cleanLayout(await parseWithDocling(bytes, cfg, respond(fixture)));
}

const block = (page: number, text: string, t: number, over: Partial<Block> = {}): Block => ({
  page,
  endPage: page,
  kind: "text",
  text,
  bbox: { l: 10, t, r: 200, b: t + 10 },
  ...over,
});

describe("blocks from the parser", () => {
  it("returns text blocks with boxes and page sizes", async () => {
    const doc = await parsed();
    expect(doc.pages[0]).toMatchObject({ page: 1, width: 600, height: 800 });
    expect(doc.blocks.find((b) => b.text === "5 Fees")).toMatchObject({ page: 1, kind: "heading", bbox: { l: 40, t: 100, r: 200, b: 120 } });
  });

  it("keeps one table block for a merged table, on the first page", async () => {
    const tables = (await parsed()).blocks.filter((b) => b.kind === "table");
    expect(tables).toHaveLength(1);
    expect(tables[0]).toMatchObject({ page: 1, endPage: 2, bbox: { t: 160, b: 740 } });
    expect(tables[0]?.text).toContain("1.0%");
  });

  it("limits the blocks of one page", async () => {
    const items = Array.from({ length: CONFIG.limits.maxBlocksPerPage + 50 }, (_, i) => ({
      order: i,
      type: "text",
      text: `line ${i}`,
      bbox: { l: 0, t: i, r: 1, b: i + 1 },
    }));
    const body = { pages: [{ page: 1, text: "x", width: 600, height: 800, items }] };
    const doc = await parseWithDocling(bytes, cfg, respond(body));
    expect(doc.blocks).toHaveLength(CONFIG.limits.maxBlocksPerPage);
  });
});

describe("findEvidenceBox", () => {
  const blocks = [block(1, "Legal name: Acme Inc", 100), block(1, "Taxed as a partnership", 130), block(2, "Other page", 100)];

  it("returns the box of the block that holds the quote", () => {
    expect(findEvidenceBox(blocks, { quote: "acme   inc", page: 1 })).toEqual({ page: 1, l: 10, t: 100, r: 200, b: 110 });
  });

  it("joins the boxes when the quote crosses two blocks", () => {
    expect(findEvidenceBox(blocks, { quote: "Acme Inc Taxed as", page: 1 })).toEqual({ page: 1, l: 10, t: 100, r: 200, b: 140 });
  });

  it("returns null when no block holds the quote", () => {
    expect(findEvidenceBox(blocks, { quote: "missing words", page: 1 })).toBeNull();
    expect(findEvidenceBox(blocks, { quote: "Other page", page: 1 })).toBeNull();
    expect(findEvidenceBox(blocks, { quote: "   ", page: 1 })).toBeNull();
  });

  it("matches a table row quote with pipes", async () => {
    const doc = await parsed();
    expect(findEvidenceBox(doc.blocks, { quote: "| A | 2.0% |", page: 1 })).toMatchObject({ page: 1, t: 160, b: 740 });
  });

  it("puts a quote from a continuation row on the first page", async () => {
    const doc = await parsed();
    expect(findEvidenceBox(doc.blocks, { quote: "| C | 1.0% |", page: 2 })).toMatchObject({ page: 1, t: 160, b: 740 });
  });
});

describe("stored pages", () => {
  it("keeps the table on its first page and sorts blocks by position", async () => {
    const pages = storedPages(await parsed());
    expect(pages[0]?.tables).toHaveLength(1);
    expect(pages[0]?.tables?.[0]?.rows).toBe(5);
    expect(pages[1]?.tables).toEqual([]);
    const tops = (pages[0]?.blocks ?? []).map((b) => b.bbox.t);
    expect(tops).toEqual([...tops].sort((a, b) => a - b));
  });

  it("limits the cells of a page and the text of a block", () => {
    const cell = { row: 0, col: 0, rowSpan: 1, colSpan: 1, text: "x".repeat(CONFIG.limits.maxCellChars + 50), header: false };
    const doc = {
      pages: [{ page: 1, text: "t" }],
      tables: [{ page: 1, endPage: 1, rows: 1, cols: 1, markdown: "", atTop: false, atBottom: false, cells: Array.from({ length: CONFIG.limits.maxCellsPerPage + 10 }, () => cell) }],
      blocks: [block(1, "y".repeat(CONFIG.limits.maxBlockChars + 10), 5)],
    };
    const [page] = storedPages(doc);
    expect(page?.tables?.[0]?.cells).toHaveLength(CONFIG.limits.maxCellsPerPage);
    expect(page?.tables?.[0]?.cells[0]?.text).toHaveLength(CONFIG.limits.maxCellChars);
    expect(page?.blocks?.[0]?.text).toHaveLength(CONFIG.limits.maxBlockChars);
  });

  it("round-trips blocks and drops database fields", async () => {
    const pages = storedPages(await parsed());
    expect(blocksOfPages(pages).filter((b) => b.kind === "table")).toMatchObject([{ page: 1, endPage: 2 }]);
    const row = { ...pages[0], text: "t", page: 1 };
    expect(Object.keys(layoutPage({ page: 3, text: "a" }))).toEqual(["page", "text"]);
    expect(layoutPage(row).blocks).toBe(row.blocks);
  });
});

describe("evidence box in the page view", () => {
  const pages = [{ page: 1, width: 600, height: 800, blocks: [{ kind: "text" as const, text: "a", bbox: { l: 1, t: 2, r: 3, b: 4 } }] }];

  it("builds a sheet only when the page has a size and blocks", () => {
    const box = { page: 1, l: 40, t: 160, r: 500, b: 740 };
    expect(sheetOf(pages, 2, box)).toMatchObject({ page: 1, width: 600, box });
    expect(sheetOf(pages, 1, null)).toMatchObject({ page: 1, box: null });
    expect(sheetOf([{ page: 1, blocks: [] }], 1, null)).toBeNull();
    expect(sheetOf(pages, 5, null)).toBeNull();
  });

  it("draws the box with the page size", () => {
    const sheet = sheetOf(pages, 1, { page: 1, l: 40, t: 160, r: 500, b: 740 });
    const html = renderToStaticMarkup(<PageView page={1} text="abc" quote="abc" sheet={sheet} />);
    expect(html).toContain('viewBox="0 0 600 800"');
    expect(html).toContain('class="sheet-box"');
    expect(html).toContain('width="460"');
    expect(html).toContain("Evidence box on page 1");
  });

  it("tells the reader when the quote has no box", () => {
    const sheet = sheetOf(pages, 1, null);
    const html = renderToStaticMarkup(<PageView page={1} text="abc" quote="abc" sheet={sheet} />);
    expect(html).not.toContain("sheet-box");
    expect(html).toContain("has no box");
  });
});
