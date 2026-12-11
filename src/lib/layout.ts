import { CONFIG } from "../config";
import type { Block, Cell, Issue, Page, ParsedDoc, Table } from "./types";

const PAGE_NUMBER_LINE = /\bpage\b|\bof\s+\d+\b|^\W*\d+\W*$/i;

function lineKey(line: string): string {
  const key = line.toLowerCase().replace(/\s+/g, " ").trim();
  return PAGE_NUMBER_LINE.test(key) ? key.replace(/\d+/g, "#") : key;
}

function edgeIndexes(lines: string[]): number[] {
  const filled = lines.flatMap((l, i) => (l.trim() === "" ? [] : [i]));
  const n = CONFIG.layout.edgeLines;
  return [...new Set([...filled.slice(0, n), ...filled.slice(-n)])].filter((i) => {
    const line = lines[i] ?? "";
    return !line.trimStart().startsWith("|") && line.length <= CONFIG.layout.maxRepeatLineChars;
  });
}

export function stripRepeatedLines(pages: Page[]): Page[] {
  const { minPagesForRepeats, repeatShare } = CONFIG.layout;
  if (pages.length < minPagesForRepeats) return pages;
  const edges = pages.map((p) => edgeIndexes(p.text.split("\n")));
  const counts = new Map<string, number>();
  pages.forEach((p, n) => {
    const lines = p.text.split("\n");
    for (const key of new Set((edges[n] ?? []).map((i) => lineKey(lines[i] ?? "")))) counts.set(key, (counts.get(key) ?? 0) + 1);
  });
  const needed = Math.max(minPagesForRepeats, Math.ceil(pages.length * repeatShare));
  return pages.map((p, n) => {
    const lines = p.text.split("\n");
    const drop = new Set((edges[n] ?? []).filter((i) => (counts.get(lineKey(lines[i] ?? "")) ?? 0) >= needed));
    if (drop.size === 0) return p;
    const text = lines.filter((_, i) => !drop.has(i)).join("\n").replace(/\n{3,}/g, "\n\n").trim();
    return { ...p, text };
  });
}

function grid(t: Table): string[][] {
  const rows = Array.from({ length: t.rows }, () => Array.from({ length: t.cols }, () => ""));
  for (const c of t.cells) {
    const row = rows[c.row];
    if (row && c.col < t.cols) row[c.col] = c.text.replace(/\|/g, "\\|").replace(/\s*\n\s*/g, " ").trim();
  }
  return rows;
}

export function tableMarkdown(t: Table): string {
  const line = (cells: string[]) => `| ${cells.join(" | ")} |`;
  const [first = [], ...rest] = grid(t);
  return [line(first), line(first.map(() => "---")), ...rest.map(line)].join("\n");
}

const startsWithHeader = (t: Table): boolean => t.cells.some((c) => c.row === 0 && c.header);

function continues(prev: Table, next: Table): boolean {
  return prev.atBottom && next.atTop && next.page === prev.endPage + 1 && prev.cols === next.cols && !startsWithHeader(next);
}

function replaceOnce(text: string, find: string, put: string): string {
  const at = find === "" ? -1 : text.indexOf(find);
  return at < 0 ? text : text.slice(0, at) + put + text.slice(at + find.length);
}

export function mergeTables(pages: Page[], tables: Table[]): Pick<ParsedDoc, "pages" | "tables"> {
  const text = new Map(pages.map((p) => [p.page, p.text]));
  const out: Table[] = [];
  for (const t of tables) {
    const prev = out.at(-1);
    if (!prev || !continues(prev, t)) {
      out.push(t);
      continue;
    }
    const cells: Cell[] = [...prev.cells, ...t.cells.map((c) => ({ ...c, row: c.row + prev.rows }))];
    const merged: Table = { ...prev, endPage: t.page, rows: prev.rows + t.rows, cells, atBottom: t.atBottom, markdown: "" };
    merged.markdown = tableMarkdown(merged);
    text.set(prev.page, replaceOnce(text.get(prev.page) ?? "", prev.markdown, merged.markdown));
    const note = `[This table continues the table on page ${prev.page}. The rows are in that table.]`;
    text.set(t.page, replaceOnce(text.get(t.page) ?? "", t.markdown, note));
    out[out.length - 1] = merged;
  }
  return { pages: pages.map((p) => ({ ...p, text: text.get(p.page) ?? p.text })), tables: out };
}

export function cellText(t: Table): string {
  return [...t.cells]
    .sort((a, b) => a.row - b.row || a.col - b.col)
    .map((c) => c.text.replace(/\s+/g, " ").trim())
    .filter(Boolean)
    .join(" ")
    .slice(0, CONFIG.limits.maxBlockChars);
}

function tableBlocks(tables: Table[]): Block[] {
  return tables.flatMap((t) => (t.bbox ? [{ page: t.page, endPage: t.endPage, kind: "table" as const, text: cellText(t), bbox: t.bbox }] : []));
}

export function cleanLayout(doc: ParsedDoc): ParsedDoc {
  const merged = mergeTables(doc.pages, doc.tables);
  return {
    pages: stripRepeatedLines(merged.pages),
    tables: merged.tables,
    blocks: [...doc.blocks, ...tableBlocks(merged.tables)],
    ...(doc.footers ? { footers: doc.footers } : {}),
  };
}

function headerRows(t: Table): Set<number> {
  return new Set(t.cells.filter((c) => c.header).map((c) => c.row));
}

function covers(c: Cell, row: number, col: number): boolean {
  return row >= c.row && row < c.row + c.rowSpan && col >= c.col && col < c.col + c.colSpan;
}

function columnName(t: Table, col: number, headers: Set<number>): string {
  return t.cells
    .filter((c) => headers.has(c.row) && covers(c, c.row, col))
    .map((c) => c.text.trim())
    .filter(Boolean)
    .join(" ");
}

function requiredColumns(t: Table, headers: Set<number>): { col: number; name: string }[] {
  return Array.from({ length: t.cols }, (_, col) => ({ col, name: columnName(t, col, headers) })).filter(({ name }) =>
    CONFIG.layout.requiredColumnWords.some((w) => name.toLowerCase().includes(w)),
  );
}

function tableNullIssues(t: Table, index: number): Issue[] {
  const headers = headerRows(t);
  const required = requiredColumns(t, headers);
  const issues: Issue[] = [];
  for (let row = 0; row < t.rows; row++) {
    if (headers.has(row)) continue;
    const bad = required.filter(({ col }) => {
      const hit = t.cells.find((c) => covers(c, row, col));
      return hit === undefined || hit.text.trim() === "";
    });
    if (bad.length === 0) continue;
    const names = bad.map((b) => `"${b.name}"`).join(", ");
    issues.push({
      path: `table_${index}.row_${row + 1}`,
      code: "null_cell",
      message: `Table ${index} on page ${t.page} has an empty cell in row ${row + 1}, column ${names}.`,
    });
  }
  return issues;
}

export function nullCellIssues(tables: Table[]): Issue[] {
  return tables.flatMap((t, i) => tableNullIssues(t, i + 1));
}
