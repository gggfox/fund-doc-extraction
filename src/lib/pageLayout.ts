import { CONFIG } from "../config";
import type { Bbox, Block, BlockKind, Cell, Evidence, EvidenceBox, Page, PageFooter, ParsedDoc, Table } from "./types";

export type StoredBlock = { kind: BlockKind; text: string; bbox: Bbox; endPage?: number };

export type StoredTable = {
  endPage: number;
  rows: number;
  cols: number;
  cells: Cell[];
  bbox?: Bbox;
};

export type StoredPage = Page & { blocks?: StoredBlock[]; tables?: StoredTable[]; footers?: string[] };

const byPosition = (a: Block, b: Block): number => a.bbox.t - b.bbox.t || a.bbox.l - b.bbox.l;

function storedBlock(b: Block): StoredBlock {
  const text = b.text.slice(0, CONFIG.limits.maxBlockChars);
  return { kind: b.kind, text, bbox: b.bbox, ...(b.endPage > b.page ? { endPage: b.endPage } : {}) };
}

function storedTable(t: Table): StoredTable {
  const cells = t.cells.slice(0, CONFIG.limits.maxCellsPerPage).map((c) => ({ ...c, text: c.text.slice(0, CONFIG.limits.maxCellChars) }));
  return { endPage: t.endPage, rows: t.rows, cols: t.cols, cells, ...(t.bbox ? { bbox: t.bbox } : {}) };
}

export function storedPages(doc: ParsedDoc): StoredPage[] {
  return doc.pages.map((p) => {
    const blocks = doc.blocks.filter((b) => b.page === p.page).sort(byPosition).slice(0, CONFIG.limits.maxBlocksPerPage);
    const own = doc.tables.filter((t) => t.page === p.page);
    const tables: StoredTable[] = [];
    let room: number = CONFIG.limits.maxCellsPerPage;
    for (const t of own) {
      if (room <= 0) break;
      const kept = storedTable({ ...t, cells: t.cells.slice(0, room) });
      room -= kept.cells.length;
      tables.push(kept);
    }
    const footers = doc.footers?.filter((f) => f.page === p.page).map((f) => f.text);
    return { ...p, blocks: blocks.map(storedBlock), tables, ...(footers ? { footers } : {}) };
  });
}

export function footersOfPages(pages: readonly { page: number; footers?: readonly string[] | undefined }[]): PageFooter[] | undefined {
  if (!pages.some((p) => p.footers)) return undefined;
  return pages.flatMap((p) => (p.footers ?? []).map((text) => ({ page: p.page, text })));
}

export function layoutPage(p: StoredPage): StoredPage {
  const { page, text, width, height, blocks, tables, footers, scanned, ocrConfidence } = p;
  return {
    page,
    text,
    ...(width !== undefined ? { width } : {}),
    ...(height !== undefined ? { height } : {}),
    ...(blocks ? { blocks } : {}),
    ...(tables ? { tables } : {}),
    ...(footers ? { footers } : {}),
    ...(scanned ? { scanned } : {}),
    ...(ocrConfidence !== undefined ? { ocrConfidence } : {}),
  };
}

export function blocksOfPages(pages: readonly { page: number; blocks?: readonly StoredBlock[] | undefined }[]): Block[] {
  return pages.flatMap((p) => (p.blocks ?? []).map((b) => ({ page: p.page, endPage: b.endPage ?? p.page, kind: b.kind, text: b.text, bbox: b.bbox })));
}

function normalize(s: string): string {
  return s.replace(/[|#*]/g, " ").replace(/\s+/g, " ").trim().toLowerCase();
}

function union(blocks: Block[], page: number): EvidenceBox | null {
  const [first, ...rest] = blocks;
  if (!first) return null;
  const box = rest.reduce<Bbox>(
    (acc, { bbox }) => ({ l: Math.min(acc.l, bbox.l), t: Math.min(acc.t, bbox.t), r: Math.max(acc.r, bbox.r), b: Math.max(acc.b, bbox.b) }),
    first.bbox,
  );
  return { page, ...box };
}

function matchIn(candidates: Block[], quote: string): Block[] {
  const ordered = [...candidates].sort(byPosition);
  let joined = "";
  const spans = ordered.map((b) => {
    const text = normalize(b.text);
    const start = joined.length;
    joined += `${text} `;
    return { b, start, end: start + text.length };
  });
  const at = joined.indexOf(quote);
  if (at < 0) return [];
  const to = at + quote.length;
  return spans.filter((s) => s.start < to && s.end > at).map((s) => s.b);
}

export function findEvidenceBox(blocks: readonly Block[], evidence: Evidence): EvidenceBox | null {
  const quote = normalize(evidence.quote);
  if (quote === "") return null;
  const onPage = blocks.filter((b) => b.page === evidence.page);
  const continued = blocks.filter((b) => b.kind === "table" && b.page < evidence.page && b.endPage >= evidence.page);
  for (const candidates of [onPage, continued]) {
    const hit = matchIn(candidates, quote);
    const page = hit[0]?.page;
    if (page !== undefined) return union(hit.filter((b) => b.page === page), page);
  }
  return null;
}

export type Sheet = { page: number; width: number; height: number; blocks: Bbox[]; box: EvidenceBox | null };

type SheetPage = { page: number; width?: number | undefined; height?: number | undefined; blocks?: readonly StoredBlock[] | undefined };

export function sheetOf(pages: readonly SheetPage[], evidencePage: number, box: EvidenceBox | null): Sheet | null {
  const page = box?.page ?? evidencePage;
  const row = pages.find((p) => p.page === page);
  if (!row || row.width === undefined || row.height === undefined || !row.blocks || row.blocks.length === 0) return null;
  return { page, width: row.width, height: row.height, blocks: row.blocks.map((b) => b.bbox), box };
}

export function boxFor(rows: readonly { path: string; bbox: EvidenceBox }[] | undefined, path: string | null): EvidenceBox | null {
  return rows?.find((r) => r.path === path)?.bbox ?? null;
}
