import type { PDFPageProxy } from "pdfjs-dist";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { PageRect } from "../../lib/pdfText";
import { layoutPages, scrollToAnchor, scrollToPage, scrollToRect, windowOf, zoomAnchor, type Focus, type PageWindow, type ScrollPoint, type ViewerLayout } from "../../lib/viewerLayout";
import { useMotionOff } from "../kit/prefs";

const START: PageWindow = { first: 1, last: 1, current: 1 };
const SMOOTH_VIEWS = 3;

const sizeOf = (el: HTMLElement) => ({ width: el.clientWidth, height: el.clientHeight });
const sameWindow = (a: PageWindow, b: PageWindow) => a.first === b.first && a.last === b.last && a.current === b.current;

function useClientWidth(region: HTMLElement | null): number {
  const [width, setWidth] = useState(0);
  useLayoutEffect(() => {
    if (!region) return;
    const measure = () => setWidth(region.clientWidth);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(region);
    return () => observer.disconnect();
  }, [region]);
  return width;
}

export type ViewerScroll = {
  layout: ViewerLayout;
  near: PageWindow;
  goToPage: (page: number) => void;
  goToRect: (page: number, rect: PageRect) => void;
};

export function useViewerScroll(region: HTMLElement | null, pages: readonly PDFPageProxy[], zoom: number, focus: Focus | null): ViewerScroll {
  const width = useClientWidth(region);
  const layout = useMemo(() => layoutPages(pages.map((p) => p.getViewport({ scale: 1 })), width, zoom), [pages, width, zoom]);
  const [near, setNear] = useState(START);
  const seen = useRef<ScrollPoint>({ left: 0, top: 0 });
  const focused = useRef(focus);
  const latest = useRef(layout);
  const still = useMotionOff();

  useLayoutEffect(() => {
    focused.current = focus;
  }, [focus]);

  useLayoutEffect(() => {
    const before = latest.current;
    latest.current = layout;
    if (!region) return;
    const anchor = before === layout ? null : zoomAnchor(before, seen.current, sizeOf(region), focused.current);
    const kept = anchor && scrollToAnchor(layout, anchor, sizeOf(region));
    if (kept) region.scrollTo({ ...kept, behavior: "instant" });
    const measure = () => {
      seen.current = { left: region.scrollLeft, top: region.scrollTop };
      const next = windowOf(layout, region.scrollTop, sizeOf(region));
      setNear((prev) => (sameWindow(prev, next) ? prev : next));
    };
    measure();
    region.addEventListener("scroll", measure, { passive: true });
    return () => region.removeEventListener("scroll", measure);
  }, [region, layout]);

  const stillRef = useRef(still);
  useEffect(() => {
    stillRef.current = still;
  }, [still]);

  const move = useCallback(
    (point: ScrollPoint | null) => {
      if (!region || !point) return;
      const close = Math.abs(point.top - region.scrollTop) < SMOOTH_VIEWS * region.clientHeight;
      region.scrollTo({ ...point, behavior: close && !stillRef.current ? "smooth" : "instant" });
    },
    [region],
  );
  const goToPage = useCallback((page: number) => move({ left: region?.scrollLeft ?? 0, top: scrollToPage(latest.current, page) }), [move, region]);
  const goToRect = useCallback((page: number, rect: PageRect) => move(region && scrollToRect(latest.current, page, rect, sizeOf(region))), [move, region]);

  return { layout, near, goToPage, goToRect };
}
