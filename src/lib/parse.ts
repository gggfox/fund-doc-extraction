import { extractText, getDocumentProxy } from "unpdf";
import { CONFIG } from "../config";
import type { Page } from "./types";

export function hasTextLayer(text: string): boolean {
  return text.trim().length >= CONFIG.ocr.minTextChars;
}

export function markScanned(pages: Page[]): Page[] {
  return pages.map((p) => (hasTextLayer(p.text) ? p : { ...p, scanned: true }));
}

export async function parsePdf(data: Uint8Array): Promise<Page[]> {
  const pdf = await getDocumentProxy(data);
  if (pdf.numPages > CONFIG.limits.maxPages) {
    throw new Error(`PDF has ${pdf.numPages} pages. Limit is ${CONFIG.limits.maxPages}.`);
  }
  const { text } = await extractText(pdf, { mergePages: false });
  return markScanned(text.map((t, i) => ({ page: i + 1, text: t.slice(0, CONFIG.limits.maxPageChars) })));
}

export function pagesToPrompt(pages: Page[], maxChars: number): string {
  const out = pages.map((p) => `[Page ${p.page}]\n${p.text}`).join("\n\n");
  return out.slice(0, maxChars);
}
