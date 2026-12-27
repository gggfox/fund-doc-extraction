import type { PageRect } from "./pdfText";

export const PAGE_GAP = 16;
export const ZOOM_STEPS = [0.5, 0.75, 1, 1.25, 1.5, 2, 3, 4] as const;

export type PageSize = { width: number; height: number };
export type ViewSize = { width: number; height: number };
export type PageBox = { left: number; top: number; width: number; height: number };
export type ViewerLayout = { scale: number; width: number; height: number; pages: PageBox[] };
export type PageWindow = { first: number; last: number; current: number };
export type ScrollPoint = { left: number; top: number };
export type Anchor = { page: number; x: number; y: number };

export function layoutPages(sizes: readonly PageSize[], viewWidth: number, zoom: number): ViewerLayout {
  const widest = Math.max(1, ...sizes.map((s) => s.width));
  const scale = (Math.max(1, viewWidth - 2 * PAGE_GAP) / widest) * zoom;
  const width = Math.max(viewWidth, widest * scale + 2 * PAGE_GAP);
  let top = PAGE_GAP;
  const pages = sizes.map((s) => {
    const box = { left: (width - s.width * scale) / 2, top, width: s.width * scale, height: s.height * scale };
    top += box.height + PAGE_GAP;
    return box;
  });
  return { scale, width, height: top, pages };
}

function pageAt(layout: ViewerLayout, y: number): number {
  const next = layout.pages.findIndex((p) => p.top > y);
  if (next < 0) return layout.pages.length;
  return Math.max(1, next);
}

export function windowOf(layout: ViewerLayout, scrollTop: number, view: ViewSize): PageWindow {
  const atEnd = scrollTop > 0 && scrollTop + view.height >= layout.height - 1;
  return {
    first: pageAt(layout, scrollTop - view.height),
    last: pageAt(layout, scrollTop + 2 * view.height),
    current: atEnd ? layout.pages.length : pageAt(layout, scrollTop + view.height / 4),
  };
}

export function anchorAt(layout: ViewerLayout, scroll: ScrollPoint, view: ViewSize): Anchor | null {
  const page = pageAt(layout, scroll.top + view.height / 2);
  const box = layout.pages[page - 1];
  if (!box) return null;
  return { page, x: (scroll.left + view.width / 2 - box.left) / box.width, y: (scroll.top + view.height / 2 - box.top) / box.height };
}

export type Focus = { page: number; rect: PageRect };

export function zoomAnchor(layout: ViewerLayout, scroll: ScrollPoint, view: ViewSize, focus: Focus | null): Anchor | null {
  const box = focus ? layout.pages[focus.page - 1] : undefined;
  if (!focus || !box) return anchorAt(layout, scroll, view);
  const x = (focus.rect.l + focus.rect.r) / 2;
  const y = (focus.rect.t + focus.rect.b) / 2;
  const top = box.top + y * box.height - scroll.top;
  const left = box.left + x * box.width - scroll.left;
  const inView = top >= 0 && top <= view.height && left >= 0 && left <= view.width;
  return inView ? { page: focus.page, x, y } : anchorAt(layout, scroll, view);
}

export function scrollToAnchor(layout: ViewerLayout, anchor: Anchor, view: ViewSize): ScrollPoint | null {
  const box = layout.pages[anchor.page - 1];
  if (!box) return null;
  return { left: Math.max(0, box.left + anchor.x * box.width - view.width / 2), top: Math.max(0, box.top + anchor.y * box.height - view.height / 2) };
}

export function scrollToPage(layout: ViewerLayout, page: number): number {
  return Math.max(0, (layout.pages[page - 1]?.top ?? PAGE_GAP) - PAGE_GAP);
}

export function scrollToRect(layout: ViewerLayout, page: number, rect: PageRect, view: ViewSize): ScrollPoint | null {
  const fits = (rect.b - rect.t) * (layout.pages[page - 1]?.height ?? 0) < view.height;
  const y = fits ? (rect.t + rect.b) / 2 : rect.t;
  const point = scrollToAnchor(layout, { page, x: (rect.l + rect.r) / 2, y }, view);
  if (!point || fits) return point;
  return { ...point, top: point.top + view.height / 2 - PAGE_GAP };
}

export function nextZoom(zoom: number, direction: 1 | -1): number {
  const step = direction > 0 ? ZOOM_STEPS.find((z) => z > zoom) : ZOOM_STEPS.findLast((z) => z < zoom);
  return step ?? zoom;
}

export function parsePageNumber(text: string, count: number): number | null {
  const page = Number.parseInt(text, 10);
  return Number.isNaN(page) ? null : Math.min(Math.max(page, 1), count);
}
