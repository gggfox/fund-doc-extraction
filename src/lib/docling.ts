import { z } from "zod";
import { CONFIG } from "../config";
import type { ParsedDoc, Table } from "./types";

const CellSchema = z.object({
  row: z.number().int().min(0),
  col: z.number().int().min(0),
  row_span: z.number().int().min(1),
  col_span: z.number().int().min(1),
  text: z.string(),
  header: z.boolean(),
});

const ItemSchema = z.object({
  type: z.string(),
  bbox: z.object({ t: z.number(), b: z.number() }),
  table: z
    .object({ rows: z.number().int().min(0), cols: z.number().int().min(0), cells: z.array(CellSchema), markdown: z.string() })
    .optional(),
});

const ResponseSchema = z.object({
  pages: z.array(
    z.object({
      page: z.number().int().min(1),
      text: z.string(),
      height: z.number().positive().optional(),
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

export type DoclingConfig = { url: string; token: string };

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function parseWithDocling(
  data: Uint8Array,
  cfg: DoclingConfig,
  fetchFn: typeof fetch = fetch,
): Promise<ParsedDoc> {
  const { doclingHttpRetries, doclingRetryBaseMs, doclingTimeoutMs, maxPages, maxPageChars, maxTables } = CONFIG.limits;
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
      return {
        pages: parsed.data.pages.map((p) => ({ page: p.page, text: p.text.slice(0, maxPageChars) })),
        tables: parsed.data.pages.flatMap(tablesOf).slice(0, maxTables),
      };
    }
    lastError = `HTTP ${res.status}`;
    if (res.status !== 429 && res.status < 500) break;
  }
  throw new Error(`Docling request failed: ${lastError}`);
}
