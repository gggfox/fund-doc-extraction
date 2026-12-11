import { CONFIG } from "../config";
import { canDocEvent, type DocStatus } from "./docStatus";
import type { Page } from "./types";

export type PageRange = { start: number; end: number };

export type SplitPlan =
  | { kind: "single" }
  | { kind: "packet"; ranges: PageRange[] }
  | { kind: "over_limit"; documents: number; pages: number };

export type SplitLimits = { maxDocuments: number; maxPages: number; markerChars: number };

const LIMITS: SplitLimits = {
  maxDocuments: CONFIG.limits.maxPacketDocuments,
  maxPages: CONFIG.limits.maxPages,
  markerChars: CONFIG.limits.pageMarkerChars,
};

const MARKER = /\bpage\s+(\d{1,3})(?:\s+of\s+\d{1,3})?\b/gi;

export function pageMarker(text: string, markerChars: number = LIMITS.markerChars): number | null {
  const trimmed = text.trim();
  const edges = [trimmed.slice(-markerChars), trimmed.slice(0, markerChars)];
  for (const edge of edges) {
    const last = [...edge.matchAll(MARKER)].at(-1)?.[1];
    if (last !== undefined) return Number(last);
  }
  return null;
}

function impliedNumber(markers: (number | null)[], i: number): number | null {
  const own = markers[i];
  if (own !== null && own !== undefined) return own;
  const next = markers[i + 1];
  return next === null || next === undefined ? null : next - 1;
}

export function documentRanges(pages: Page[], markerChars: number = LIMITS.markerChars): PageRange[] {
  const sorted = [...pages].sort((a, b) => a.page - b.page);
  const markers = sorted.map((p) => pageMarker(p.text, markerChars));
  const ranges: PageRange[] = [];
  sorted.forEach((p, i) => {
    const current = ranges.at(-1);
    if (current && impliedNumber(markers, i) !== 1) current.end = p.page;
    else ranges.push({ start: p.page, end: p.page });
  });
  return ranges;
}

export function planSplit(pages: Page[], limits: SplitLimits = LIMITS): SplitPlan {
  const ranges = documentRanges(pages, limits.markerChars);
  if (ranges.length <= 1) return { kind: "single" };
  if (ranges.length > limits.maxDocuments || pages.length > limits.maxPages) {
    return { kind: "over_limit", documents: ranges.length, pages: pages.length };
  }
  return { kind: "packet", ranges };
}

export const sameRange = (a: PageRange, b: PageRange): boolean => a.start === b.start && a.end === b.end;

export function missingRanges(existing: (PageRange | undefined)[], wanted: PageRange[]): PageRange[] {
  return wanted.filter((w) => !existing.some((e) => e !== undefined && sameRange(e, w)));
}

export const pagesIn = <T extends Page>(pages: T[], range: PageRange): T[] =>
  pages.filter((p) => p.page >= range.start && p.page <= range.end);

export const childKey = (parentSha256: string, range: PageRange): string =>
  `${parentSha256}#pages-${range.start}-${range.end}`;

export const childFilename = (parentFilename: string, range: PageRange): string =>
  `${parentFilename} (pages ${range.start}-${range.end})`.slice(0, 200);

export const PACKET_STATUSES = ["running", "needs_review", "failed", "approved", "rejected"] as const;
export type PacketStatus = (typeof PACKET_STATUSES)[number];

const SETTLED: ReadonlySet<DocStatus> = new Set<DocStatus>(["needs_review", "approved", "rejected", "failed", "quarantined"]);

export function packetStatus(children: DocStatus[]): PacketStatus {
  if (children.some((s) => s === "failed" || s === "quarantined")) return "failed";
  if (children.length === 0 || children.some((s) => !SETTLED.has(s))) return "running";
  if (children.includes("needs_review")) return "needs_review";
  if (children.includes("rejected")) return "rejected";
  return "approved";
}

export type PacketChild = { id: string; filename: string; status: DocStatus; pageRange?: PageRange };
export type PacketRow = PacketChild & { pages: string };

export function pageLabel(range: PageRange | undefined): string {
  if (range === undefined) return "-";
  return range.start === range.end ? String(range.start) : `${range.start}-${range.end}`;
}

export function packetRows(children: PacketChild[], limit: number): { rows: PacketRow[]; hidden: number } {
  const sorted = [...children].sort((a, b) => (a.pageRange?.start ?? Infinity) - (b.pageRange?.start ?? Infinity));
  return {
    rows: sorted.slice(0, limit).map((c) => ({ ...c, pages: pageLabel(c.pageRange) })),
    hidden: Math.max(0, sorted.length - limit),
  };
}

export type RerunChild<Id extends string> = { _id: Id; event: "RERUN" | "RETRY" };

export function rerunnableChildren<Id extends string>(
  children: { _id: Id; status: DocStatus; pageRange?: PageRange }[],
  wanted: PageRange[],
): RerunChild<Id>[] {
  const out: RerunChild<Id>[] = [];
  for (const c of children) {
    const { pageRange } = c;
    if (pageRange === undefined || !wanted.some((w) => sameRange(w, pageRange))) continue;
    const event = c.status === "failed" ? "RETRY" : "RERUN";
    if (canDocEvent(c.status, { type: event })) out.push({ _id: c._id, event });
  }
  return out;
}
