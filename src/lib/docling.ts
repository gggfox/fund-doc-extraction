import { z } from "zod";
import { CONFIG } from "../config";
import type { Page } from "./types";

const ResponseSchema = z.object({
  pages: z.array(z.object({ page: z.number().int().min(1), text: z.string() })),
});

export type DoclingConfig = { url: string; token: string };

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function parseWithDocling(
  data: Uint8Array,
  cfg: DoclingConfig,
  fetchFn: typeof fetch = fetch,
): Promise<Page[]> {
  const { doclingHttpRetries, doclingRetryBaseMs, doclingTimeoutMs, maxPages, maxPageChars } = CONFIG.limits;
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
      return parsed.data.pages.map((p) => ({ page: p.page, text: p.text.slice(0, maxPageChars) }));
    }
    lastError = `HTTP ${res.status}`;
    if (res.status !== 429 && res.status < 500) break;
  }
  throw new Error(`Docling request failed: ${lastError}`);
}
