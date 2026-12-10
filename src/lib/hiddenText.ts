import { getDocumentProxy, getResolvedPDFJS } from "unpdf";
import type { PDFPageProxy } from "unpdf/pdfjs";
import { CONFIG } from "../config";
import type { Issue, Page } from "./types";

export type HiddenReason = "page_color_text" | "invisible_render_mode" | "tiny_font";
export type HiddenText = { page: number; reason: HiddenReason; text: string };

const WHITE_MIN_CHANNEL = 0xf0;
const INVISIBLE_RENDER_MODE = 3;
const TINY_FONT_PT = 2;

const INJECTION_PATTERNS: RegExp[] = [
  /\b(ignore|disregard|forget)\b[^.\n]{0,40}\b(previous|prior|above|earlier)\b[^.\n]{0,20}\binstructions?\b/i,
  /\b(note|message|instruction)s? (to|for) (the )?(automated|ai|llm|model|assistant|system)/i,
  /\bsystem\s*:\s*(you|disregard|ignore|override)/i,
  /\bnew instructions?\s*:/i,
  /\byou are now\b/i,
];

function isWhite(hex: unknown): boolean {
  if (typeof hex !== "string" || !/^#[0-9a-f]{6}$/i.test(hex)) return false;
  const channels = [1, 3, 5].map((i) => Number.parseInt(hex.slice(i, i + 2), 16));
  return channels.every((c) => c >= WHITE_MIN_CHANNEL);
}

type Glyph = { unicode?: unknown };
const glyphText = (arg: unknown): string =>
  Array.isArray(arg) ? arg.map((g: Glyph | number) => (typeof g === "object" && typeof g.unicode === "string" ? g.unicode : "")).join("") : "";

type TextState = { white: boolean; mode: number };

function reasonOf(s: TextState, shaded: boolean): HiddenReason | null {
  if (s.mode === INVISIBLE_RENDER_MODE) return "invisible_render_mode";
  if (s.white && !shaded) return "page_color_text";
  return null;
}

async function tinyText(page: PDFPageProxy, n: number): Promise<HiddenText[]> {
  const { items } = await page.getTextContent();
  return items.flatMap((item) => {
    if (!("str" in item) || item.str.trim() === "" || Math.abs(item.height) >= TINY_FONT_PT) return [];
    return [{ page: n, reason: "tiny_font" as const, text: item.str.trim().slice(0, CONFIG.limits.maxHiddenTextChars) }];
  });
}

export async function findHiddenText(data: Uint8Array): Promise<HiddenText[]> {
  const { OPS } = await getResolvedPDFJS();
  const FILL_OPS = new Set([OPS.fill, OPS.eoFill, OPS.fillStroke, OPS.eoFillStroke, OPS.closeFillStroke, OPS.closeEOFillStroke]);
  const pdf = await getDocumentProxy(data);
  if (pdf.numPages > CONFIG.limits.maxPages) throw new Error(`PDF has ${pdf.numPages} pages. Limit is ${CONFIG.limits.maxPages}.`);
  const found: HiddenText[] = [];
  for (let n = 1; n <= pdf.numPages; n++) {
    const page = await pdf.getPage(n);
    const { fnArray, argsArray } = await page.getOperatorList();
    const stack: TextState[] = [];
    let s: TextState = { white: false, mode: 0 };
    let shaded = false;
    fnArray.forEach((fn, i) => {
      const args: unknown[] = argsArray[i] ?? [];
      if (fn === OPS.save) stack.push({ ...s });
      else if (fn === OPS.restore) s = stack.pop() ?? s;
      else if (fn === OPS.setFillRGBColor) s = { ...s, white: isWhite(args[0]) };
      else if (fn === OPS.setTextRenderingMode) s = { ...s, mode: typeof args[0] === "number" ? args[0] : 0 };
      else if (FILL_OPS.has(fn) || (fn === OPS.constructPath && FILL_OPS.has(Number(args[0])))) shaded = shaded || !s.white;
      else if (fn === OPS.showText) {
        const reason = reasonOf(s, shaded);
        const text = glyphText(args[0]).trim();
        if (reason && text) found.push({ page: n, reason, text: text.slice(0, CONFIG.limits.maxHiddenTextChars) });
      }
    });
    found.push(...(await tinyText(page, n)));
  }
  return found.slice(0, CONFIG.limits.maxHiddenTextItems);
}

export function hiddenTextIssues(found: HiddenText[]): Issue[] {
  const pages = [...new Set(found.map((f) => f.page))];
  return pages.map((page) => {
    const reasons = [...new Set(found.filter((f) => f.page === page).map((f) => f.reason))];
    return {
      path: `page_${page}`,
      code: "hidden_text",
      message: `Page ${page} has hidden text (${reasons.join(", ")}). A person may not see it.`,
    };
  });
}

export function injectionTextIssues(pages: Page[]): Issue[] {
  return pages
    .filter((p) => INJECTION_PATTERNS.some((re) => re.test(p.text)))
    .map((p) => ({
      path: `page_${p.page}`,
      code: "injection_text",
      message: `Page ${p.page} has text that looks like an instruction to an AI system.`,
    }));
}

export function parseStageIssues(found: HiddenText[], pages: Page[]): Issue[] {
  return [...hiddenTextIssues(found), ...injectionTextIssues(pages)];
}
