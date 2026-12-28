import type { PDFPageProxy } from "pdfjs-dist";
import type { EvidenceTarget } from "../../lib/evidenceTarget";
import { boxRect, hasText, quoteRects, type MeasureRun, type PageFrame, type PageRect, type TextRun } from "../../lib/pdfText";

export type Located =
  | { kind: "none" }
  | { kind: "missing_page"; page: number }
  | { kind: "no_text"; page: number }
  | { kind: "not_found"; page: number }
  | { kind: "shown"; page: number; rects: PageRect[] };

const DEFAULT_ASCENT = 0.8;
const DEFAULT_DESCENT = -0.2;

type Run = TextRun & { fontFamily: string };

const metric = (value: number | undefined, fallback: number): number => (value !== undefined && Number.isFinite(value) && value !== 0 ? value : fallback);

async function readRuns(page: PDFPageProxy): Promise<Run[]> {
  const { items, styles } = await page.getTextContent();
  return items.flatMap((item) => {
    if (!("str" in item)) return [];
    const style = styles[item.fontName];
    return [
      {
        str: item.str,
        hasEOL: item.hasEOL,
        width: item.width,
        transform: item.transform.map(Number),
        ascent: metric(style?.ascent, DEFAULT_ASCENT),
        descent: metric(style?.descent, DEFAULT_DESCENT),
        fontFamily: style?.fontFamily ?? "sans-serif",
      },
    ];
  });
}

function textMeasure(runs: readonly Run[]): MeasureRun {
  const context = document.createElement("canvas").getContext("2d");
  const families = new Map<TextRun, string>(runs.map((r) => [r, r.fontFamily]));
  return (run, end) => {
    if (end <= 0) return 0;
    if (end >= run.str.length) return 1;
    if (!context) return end / run.str.length;
    context.font = `30px ${families.get(run) ?? "sans-serif"}`;
    const full = context.measureText(run.str).width;
    return full > 0 ? context.measureText(run.str.slice(0, end)).width / full : end / run.str.length;
  };
}

function frameOf(page: PDFPageProxy): PageFrame {
  const { width, height, transform } = page.getViewport({ scale: 1 });
  return { width, height, transform: transform.map(Number) };
}

export async function locateEvidence(target: EvidenceTarget, pages: readonly PDFPageProxy[]): Promise<Located> {
  if (target.kind === "none" || target.kind === "missing_page") return target;
  const page = pages[target.page - 1];
  if (!page) return { kind: "missing_page", page: target.page };
  if (target.kind === "box") return { kind: "shown", page: target.page, rects: [boxRect(target.box, frameOf(page))] };
  const runs = await readRuns(page);
  if (!hasText(runs)) return { kind: "no_text", page: target.page };
  const rects = quoteRects(runs, target.quote, frameOf(page), textMeasure(runs));
  return rects.length > 0 ? { kind: "shown", page: target.page, rects } : { kind: "not_found", page: target.page };
}
