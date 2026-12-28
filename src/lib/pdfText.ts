export type TextRun = {
  str: string;
  hasEOL: boolean;
  width: number;
  transform: readonly number[];
  ascent: number;
  descent: number;
};

export type RunSpan = { run: number; from: number; to: number };

export type PageRect = { l: number; t: number; r: number; b: number };

export type PageFrame = { width: number; height: number; transform: readonly number[] };

type WidthShare = number;

export type MeasureRun = (run: TextRun, end: number) => WidthShare;

const DROPPED = /[\s|#*\u00AD\u200B-\u200D\uFEFF]/u;
const WORD = /[\p{L}\p{N}]/u;
const DASHES = /[\u2010-\u2015\u2212]/g;
const SINGLE_QUOTES = /[\u2018\u2019]/g;
const DOUBLE_QUOTES = /[\u201C\u201D]/g;

const fold = (c: string): string =>
  c.normalize("NFKC").toLowerCase().replace(DASHES, "-").replace(SINGLE_QUOTES, "'").replace(DOUBLE_QUOTES, '"');

type Source = { run: number; at: number; size: number; afterGap: boolean };

function squash(runs: readonly { str: string; hasEOL: boolean }[]): { text: string; sources: Source[] } {
  let text = "";
  const sources: Source[] = [];
  let afterGap = true;
  runs.forEach(({ str, hasEOL }, run) => {
    let at = 0;
    for (const char of str) {
      if (DROPPED.test(char)) afterGap = true;
      else {
        for (const c of fold(char).replace(/\s/g, "")) {
          for (let unit = 0; unit < c.length; unit++) sources.push({ run, at, size: char.length, afterGap });
          text += c;
          afterGap = false;
        }
      }
      at += char.length;
    }
    if (hasEOL) afterGap = true;
  });
  return { text, sources };
}

function isEdge(text: string, sources: readonly Source[], at: number): boolean {
  if (at === 0 || at === text.length || sources[at]?.afterGap === true) return true;
  return !(WORD.test(text.charAt(at - 1)) && WORD.test(text.charAt(at)));
}

function indexOfQuote(text: string, sources: readonly Source[], quote: string): number {
  const first = text.indexOf(quote);
  for (let at = first; at >= 0; at = text.indexOf(quote, at + 1)) {
    if (isEdge(text, sources, at) && isEdge(text, sources, at + quote.length)) return at;
  }
  return first;
}

export function findQuote(runs: readonly { str: string; hasEOL: boolean }[], quote: string): RunSpan[] {
  const wanted = squash([{ str: quote, hasEOL: false }]).text;
  if (wanted === "") return [];
  const { text, sources } = squash(runs);
  const start = indexOfQuote(text, sources, wanted);
  if (start < 0) return [];
  const spans: RunSpan[] = [];
  for (const { run, at, size } of sources.slice(start, start + wanted.length)) {
    const last = spans.at(-1);
    if (last?.run === run) last.to = at + size;
    else spans.push({ run, from: at, to: at + size });
  }
  return spans;
}

export const hasText = (runs: readonly { str: string }[]): boolean => runs.some((r) => r.str.trim() !== "");

const at = (values: readonly number[], index: number): number => values[index] ?? 0;

function multiply(m: readonly number[], n: readonly number[]): number[] {
  return [
    at(m, 0) * at(n, 0) + at(m, 2) * at(n, 1),
    at(m, 1) * at(n, 0) + at(m, 3) * at(n, 1),
    at(m, 0) * at(n, 2) + at(m, 2) * at(n, 3),
    at(m, 1) * at(n, 2) + at(m, 3) * at(n, 3),
    at(m, 0) * at(n, 4) + at(m, 2) * at(n, 5) + at(m, 4),
    at(m, 1) * at(n, 4) + at(m, 3) * at(n, 5) + at(m, 5),
  ];
}

const clampShare = (n: number): number => Math.min(1, Math.max(0, n));

function toPageRect(edges: PageRect, frame: PageFrame): PageRect {
  return {
    l: clampShare(edges.l / frame.width),
    t: clampShare(edges.t / frame.height),
    r: clampShare(edges.r / frame.width),
    b: clampShare(edges.b / frame.height),
  };
}

function spanRect(run: TextRun, span: RunSpan, frame: PageFrame, measure: MeasureRun): PageRect {
  const m = multiply(frame.transform, run.transform);
  const along = Math.hypot(at(m, 0), at(m, 1)) || 1;
  const xs: number[] = [];
  const ys: number[] = [];
  for (const end of [span.from, span.to]) {
    const x = (run.width * measure(run, end)) / along;
    for (const y of [run.ascent, run.descent]) {
      xs.push(at(m, 0) * x + at(m, 2) * y + at(m, 4));
      ys.push(at(m, 1) * x + at(m, 3) * y + at(m, 5));
    }
  }
  return toPageRect({ l: Math.min(...xs), t: Math.min(...ys), r: Math.max(...xs), b: Math.max(...ys) }, frame);
}

function sameLine(a: PageRect, b: PageRect): boolean {
  const shared = Math.min(a.b, b.b) - Math.max(a.t, b.t);
  return shared > 0.5 * Math.min(a.b - a.t, b.b - b.t);
}

export function quoteRects(runs: readonly TextRun[], quote: string, frame: PageFrame, measure: MeasureRun): PageRect[] {
  const lines: PageRect[] = [];
  for (const span of findQuote(runs, quote)) {
    const run = runs[span.run];
    if (!run) continue;
    const rect = spanRect(run, span, frame, measure);
    const last = lines.at(-1);
    if (last && sameLine(last, rect)) {
      Object.assign(last, { l: Math.min(last.l, rect.l), t: Math.min(last.t, rect.t), r: Math.max(last.r, rect.r), b: Math.max(last.b, rect.b) });
    } else lines.push(rect);
  }
  return lines;
}

export function boxRect(box: PageRect, frame: PageFrame): PageRect {
  return toPageRect(box, frame);
}
