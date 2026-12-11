import { describe, expect, it, vi } from "vitest";
import { parseWithDocling } from "../src/lib/docling";
import { cleanLayout, mergeTables, nullCellIssues, stripRepeatedLines, tableMarkdown } from "../src/lib/layout";
import { pagesToPrompt } from "../src/lib/parse";
import type { Cell, Page, Table } from "../src/lib/types";
import fixture from "./fixtures/docling-two-page-table.json";

const cfg = { url: "https://docling.example.test", token: "t".repeat(32) };
const bytes = new Uint8Array([37, 80, 68, 70]);
const respond = (body: unknown) => vi.fn().mockResolvedValue(new Response(JSON.stringify(body), { status: 200 }));

const cell = (row: number, col: number, text: string, over: Partial<Cell> = {}): Cell => ({
  row,
  col,
  rowSpan: 1,
  colSpan: 1,
  text,
  header: false,
  ...over,
});

function table(over: Partial<Table> & Pick<Table, "cells">): Table {
  return { page: 1, endPage: 1, rows: 2, cols: 2, markdown: "", atTop: false, atBottom: false, ...over };
}

describe("parseWithDocling tables", () => {
  it("returns tables with cells and flags at the page edges", async () => {
    const { tables } = await parseWithDocling(bytes, cfg, respond(fixture));
    expect(tables.map((t) => [t.page, t.rows, t.cols, t.atTop, t.atBottom])).toEqual([
      [1, 3, 2, false, true],
      [2, 2, 2, true, false],
    ]);
    expect(tables[0]?.cells.find((c) => c.text === "Rate")).toMatchObject({ row: 0, col: 1, header: true });
  });

  it("limits the number of tables and cells", async () => {
    const big = {
      pages: [
        {
          page: 1,
          text: "x",
          width: 600,
          height: 800,
          items: Array.from({ length: 300 }, (_, i) => ({
            order: i + 1,
            type: "table",
            text: "",
            bbox: { l: 0, t: 100, r: 1, b: 200 },
            table: { rows: 1, cols: 1, cells: [{ row: 0, col: 0, row_span: 1, col_span: 1, text: "a", header: false }], markdown: "| a |" },
          })),
        },
      ],
    };
    const { tables } = await parseWithDocling(bytes, cfg, respond(big));
    expect(tables.length).toBeLessThanOrEqual(100);
  });
});

describe("stripRepeatedLines", () => {
  const pages: Page[] = [1, 2, 3, 4].map((n) => ({ page: n, text: `ACME Fund LP\n\nBody ${n}\n\nPage ${n} of 4` }));

  it("removes a header and a footer that repeat on most pages", () => {
    const out = stripRepeatedLines(pages);
    expect(out.map((p) => p.text)).toEqual(["Body 1", "Body 2", "Body 3", "Body 4"]);
  });

  it("keeps a line that appears on one page only", () => {
    const out = stripRepeatedLines([...pages.slice(0, 3), { page: 4, text: "Body 4\n\nSigned by the GP" }]);
    expect(out[3]?.text).toBe("Body 4\n\nSigned by the GP");
  });

  it("does nothing for a document with fewer than three pages", () => {
    const two = pages.slice(0, 2);
    expect(stripRepeatedLines(two)).toEqual(two);
  });

  it("never removes a table row", () => {
    const rows: Page[] = [1, 2, 3].map((n) => ({ page: n, text: `Unique ${"x".repeat(n)}\n\n| a | b |` }));
    expect(stripRepeatedLines(rows)).toEqual(rows);
  });
});

describe("mergeTables", () => {
  const head = [cell(0, 0, "Class", { header: true }), cell(0, 1, "Rate", { header: true })];

  it("joins a table that continues on the next page", () => {
    const a = table({ rows: 2, atBottom: true, markdown: "A", cells: [...head, cell(1, 0, "A"), cell(1, 1, "2%")] });
    const b = table({ page: 2, endPage: 2, rows: 1, atTop: true, markdown: "B", cells: [cell(0, 0, "B"), cell(0, 1, "1%")] });
    const pages: Page[] = [
      { page: 1, text: "intro\n\nA" },
      { page: 2, text: "B\n\nafter" },
    ];
    const out = mergeTables(pages, [a, b]);
    expect(out.tables).toHaveLength(1);
    expect(out.tables[0]).toMatchObject({ page: 1, endPage: 2, rows: 3, cols: 2 });
    expect(out.tables[0]?.cells.find((c) => c.text === "B")?.row).toBe(2);
    expect(out.pages[0]?.text).toContain("| B | 1% |");
    expect(out.pages[1]?.text).not.toContain("B\n");
    expect(out.pages[1]?.text).toContain("after");
  });

  it("does not join when the column count differs", () => {
    const a = table({ atBottom: true, cells: head });
    const b = table({ page: 2, endPage: 2, cols: 3, atTop: true, cells: [cell(0, 0, "x")] });
    expect(mergeTables([], [a, b]).tables).toHaveLength(2);
  });

  it("does not join when the next table starts with a header row", () => {
    const a = table({ atBottom: true, cells: head });
    const b = table({ page: 2, endPage: 2, atTop: true, cells: head });
    expect(mergeTables([], [a, b]).tables).toHaveLength(2);
  });

  it("does not join when the first table does not end the page", () => {
    const a = table({ atBottom: false, cells: head });
    const b = table({ page: 2, endPage: 2, atTop: true, cells: [cell(0, 0, "x"), cell(0, 1, "y")] });
    expect(mergeTables([], [a, b]).tables).toHaveLength(2);
  });

  it("joins a table over three pages", () => {
    const row = (page: number) => table({ page, endPage: page, rows: 1, atTop: true, atBottom: true, cells: [cell(0, 0, "x"), cell(0, 1, "y")] });
    const a = table({ atBottom: true, cells: head });
    const out = mergeTables([], [a, row(2), row(3)]);
    expect(out.tables).toHaveLength(1);
    expect(out.tables[0]).toMatchObject({ endPage: 3, rows: 4 });
  });
});

describe("tableMarkdown", () => {
  it("writes a header separator and escapes pipes", () => {
    const md = tableMarkdown(table({ cells: [cell(0, 0, "a|b", { header: true }), cell(0, 1, "c", { header: true }), cell(1, 0, "1"), cell(1, 1, "2")] }));
    expect(md).toBe("| a\\|b | c |\n| --- | --- |\n| 1 | 2 |");
  });
});

describe("nullCellIssues", () => {
  const head = [cell(0, 0, "Class", { header: true }), cell(0, 1, "Management fee rate", { header: true })];

  it("flags an empty cell in a required column on that row", () => {
    const t = table({ cells: [...head, cell(1, 0, "A"), cell(1, 1, " ")] });
    expect(nullCellIssues([t])).toEqual([
      { path: "table_1.row_2", code: "null_cell", message: expect.stringContaining("Management fee rate") },
    ]);
  });

  it("flags a position that has no cell", () => {
    expect(nullCellIssues([table({ cells: [...head, cell(1, 0, "A")] })])).toHaveLength(1);
  });

  it("ignores an empty cell in a column that is not required", () => {
    const t = table({ cells: [...head, cell(1, 0, ""), cell(1, 1, "2%")] });
    expect(nullCellIssues([t])).toEqual([]);
  });

  it("does not flag a position covered by a row span", () => {
    const t = table({ rows: 3, cells: [...head, cell(1, 0, "A"), cell(1, 1, "2%", { rowSpan: 2 }), cell(2, 0, "B")] });
    expect(nullCellIssues([t])).toEqual([]);
  });

  it("gives one issue for a row with several null cells", () => {
    const t = table({ cols: 3, cells: [...head, cell(0, 2, "Amount", { header: true }), cell(1, 0, "A")] });
    expect(nullCellIssues([t])).toHaveLength(1);
  });
});

describe("two-page fixture", () => {
  it("gives one merged table, no repeated lines in the prompt and one null_cell", async () => {
    const parsed = await parseWithDocling(bytes, cfg, respond(fixture));
    const clean = cleanLayout(parsed);
    expect(clean.tables).toHaveLength(1);
    expect(clean.tables[0]).toMatchObject({ page: 1, endPage: 2, rows: 5 });
    const prompt = pagesToPrompt(clean.pages, 100_000);
    expect(prompt).not.toContain("Confidential");
    expect(prompt).not.toMatch(/Page \d of 3/);
    expect(prompt).toContain("| D |");
    expect(prompt).toContain("The term is ten years.");
    expect(nullCellIssues(clean.tables)).toEqual([expect.objectContaining({ code: "null_cell", path: "table_1.row_5" })]);
  });
});
