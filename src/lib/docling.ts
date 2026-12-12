import { z } from "zod";
import { CONFIG } from "../config";
import type { Block, PageFooter, ParsedDoc, Table } from "./types";

const CellSchema = z.object({
  row: z.number().int().min(0),
  col: z.number().int().min(0),
  row_span: z.number().int().min(1),
  col_span: z.number().int().min(1),
  text: z.string(),
  header: z.boolean(),
});

const BboxSchema = z.object({ l: z.number(), t: z.number(), r: z.number(), b: z.number() });

const ItemSchema = z.object({
  type: z.string(),
  text: z.string().default(""),
  bbox: BboxSchema,
  table: z
    .object({ rows: z.number().int().min(0), cols: z.number().int().min(0), cells: z.array(CellSchema), markdown: z.string() })
    .optional(),
});

const ResponseSchema = z.object({
  pages: z.array(
    z.object({
      page: z.number().int().min(1),
      text: z.string(),
      width: z.number().positive().optional(),
      height: z.number().positive().optional(),
      scanned: z.boolean().default(false),
      ocr_confidence: z.number().min(0).max(1).nullish(),
      items: z.array(ItemSchema).default([]),
    }),
  ),
});

type ParsedPage = z.infer<typeof ResponseSchema>["pages"][number];

function tablesOf(p: ParsedPage): Table[] {
  const height = p.height;
  if (height === undefined) return [];
  const band = height * CONFIG.layout.edgeBandShare;
  return p.items.flatMap((item, idx) => {
    if (item.type !== "table" || !item.table) return [];
    const { rows, cols, cells, markdown } = item.table;
    return [
      {
        page: p.page,
        endPage: p.page,
        bbox: item.bbox,
        rows,
        cols,
        markdown,
        atTop: !p.items.slice(0, idx).some((o) => o.bbox.b > band),
        atBottom: !p.items.slice(idx + 1).some((o) => o.bbox.t < height - band),
        cells: cells.slice(0, CONFIG.limits.maxTableCells).map((c) => ({
          row: c.row,
          col: c.col,
          rowSpan: c.row_span,
          colSpan: c.col_span,
          text: c.text,
          header: c.header,
        })),
      },
    ];
  });
}

const TEXT_KINDS = ["text", "heading"] as const;

function blocksOf(p: ParsedPage): Block[] {
  return p.items.flatMap((item) => {
    const kind = TEXT_KINDS.find((k) => k === item.type);
    const text = item.text.trim().slice(0, CONFIG.limits.maxBlockChars);
    if (!kind || text === "") return [];
    return [{ page: p.page, endPage: p.page, kind, text, bbox: item.bbox }];
  }).slice(0, CONFIG.limits.maxBlocksPerPage);
}

function footersOf(p: ParsedPage): PageFooter[] {
  return p.items
    .filter((item) => item.type === "footer")
    .map((item) => ({ page: p.page, text: item.text.trim().slice(0, CONFIG.limits.maxFooterChars) }))
    .filter((f) => f.text !== "")
    .slice(0, CONFIG.limits.maxFootersPerPage);
}

function pageOf(p: ParsedPage) {
  const size = p.width !== undefined && p.height !== undefined ? { width: p.width, height: p.height } : {};
  const ocr = p.scanned ? { scanned: true, ...(typeof p.ocr_confidence === "number" ? { ocrConfidence: p.ocr_confidence } : {}) } : {};
  return { page: p.page, text: p.text.slice(0, CONFIG.limits.maxPageChars), ...size, ...ocr };
}

export type DoclingConfig = { url: string; token: string };

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function parseWithDocling(
  data: Uint8Array,
  cfg: DoclingConfig,
  fetchFn: typeof fetch = fetch,
): Promise<ParsedDoc> {
  const { doclingHttpRetries, doclingRetryBaseMs, doclingTimeoutMs, maxPages, maxOcrPages, maxTables } = CONFIG.limits;
  let lastError = "";
  for (let attempt = 0; attempt <= doclingHttpRetries; attempt++) {
    if (attempt > 0) await sleep(doclingRetryBaseMs * 2 ** (attempt - 1));
    const form = new FormData();
    form.append("file", new Blob([new Uint8Array(data)], { type: "application/pdf" }), "document.pdf");
    let res: Response;
    try {
      res = await fetchFn(`${cfg.url}/parse`, {
        method: "POST",
        headers: { Authorization: `Bearer ${cfg.token}` },
        body: form,
        signal: AbortSignal.timeout(doclingTimeoutMs),
      });
    } catch (e) {
      lastError = e instanceof Error ? e.name : "network error";
      continue;
    }
    if (res.ok) {
      const parsed = ResponseSchema.safeParse(await res.json());
      if (!parsed.success) throw new Error("Docling service returned an unexpected response.");
      if (parsed.data.pages.length > maxPages) {
        throw new Error(`PDF has ${parsed.data.pages.length} pages. Limit is ${maxPages}.`);
      }
      const scanned = parsed.data.pages.filter((p) => p.scanned).length;
      if (scanned > maxOcrPages) {
        throw new Error(`PDF has ${scanned} scanned pages. OCR limit is ${maxOcrPages}.`);
      }
      return {
        pages: parsed.data.pages.map(pageOf),
        tables: parsed.data.pages.flatMap(tablesOf).slice(0, maxTables),
        blocks: parsed.data.pages.flatMap(blocksOf),
        footers: parsed.data.pages.flatMap(footersOf),
      };
    }
    lastError = `HTTP ${res.status}`;
    if (res.status !== 429 && res.status < 500) break;
  }
  throw new Error(`Docling request failed: ${lastError}`);
}
