import { describe, expect, it } from "vitest";
import { anchorAt, layoutPages, nextZoom, PAGE_GAP, parsePageNumber, scrollToAnchor, scrollToPage, scrollToRect, windowOf, zoomAnchor } from "../src/lib/viewerLayout";

const view = { width: 632, height: 500 };
const sizes = Array.from({ length: 100 }, () => ({ width: 600, height: 800 }));
const fit = layoutPages(sizes, view.width, 1);

describe("layoutPages", () => {
  it("fits the widest page and centers a narrow page", () => {
    const { scale, width, pages } = layoutPages([{ width: 1200, height: 600 }, { width: 600, height: 800 }], view.width, 1);
    expect(scale).toBe(0.5);
    expect(width).toBe(632);
    expect(pages[0]).toEqual({ left: PAGE_GAP, top: PAGE_GAP, width: 600, height: 300 });
    expect(pages[1]).toEqual({ left: 166, top: 332, width: 300, height: 400 });
  });

  it("gives horizontal space for a large zoom", () => {
    expect(layoutPages(sizes, view.width, 2).width).toBe(1232);
  });
});

describe("windowOf", () => {
  it("keeps only the pages near the view in a long document", () => {
    expect(windowOf(fit, 0, view)).toEqual({ first: 1, last: 2, current: 1 });
    const middle = windowOf(fit, scrollToPage(fit, 50), view);
    expect(middle.current).toBe(50);
    expect(middle.last - middle.first).toBeLessThanOrEqual(3);
  });

  it("reports the last page at the end", () => {
    expect(windowOf(fit, fit.height - view.height, view).current).toBe(100);
  });
});

describe("anchors", () => {
  it("keeps the same point in the center after a zoom", () => {
    const scroll = { left: 0, top: 2000 };
    const anchor = anchorAt(fit, scroll, view);
    if (!anchor) throw new Error("No anchor.");
    const zoomed = layoutPages(sizes, view.width, 2);
    const moved = scrollToAnchor(zoomed, anchor, view);
    if (!moved) throw new Error("No scroll point.");
    const after = anchorAt(zoomed, moved, view);
    expect(after?.page).toBe(anchor.page);
    expect(after?.y).toBeCloseTo(anchor.y);
  });
});

describe("zoomAnchor", () => {
  const rect = { l: 0.1, t: 0.1, r: 0.3, b: 0.1 };

  it("keeps the evidence in view when it is in view", () => {
    expect(zoomAnchor(fit, { left: 0, top: 0 }, view, { page: 1, rect })).toEqual({ page: 1, x: 0.2, y: 0.1 });
  });

  it("keeps the center when the evidence is not in view", () => {
    const scroll = { left: 0, top: 5000 };
    expect(zoomAnchor(fit, scroll, view, { page: 1, rect })).toEqual(anchorAt(fit, scroll, view));
    expect(zoomAnchor(fit, scroll, view, null)).toEqual(anchorAt(fit, scroll, view));
  });
});

describe("scrollToRect", () => {
  it("puts the evidence in the middle of the view", () => {
    const point = scrollToRect(fit, 2, { l: 0, t: 0.5, r: 1, b: 0.5 }, view);
    expect(point?.top).toBe(PAGE_GAP + 800 + PAGE_GAP + 400 - 250);
  });

  it("shows the start of evidence that is taller than the view", () => {
    const point = scrollToRect(fit, 2, { l: 0, t: 0.1, r: 1, b: 0.9 }, view);
    expect(point?.top).toBe(PAGE_GAP + 800 + PAGE_GAP + 80 - PAGE_GAP);
  });

  it("ignores a page that does not exist", () => {
    expect(scrollToRect(fit, 101, { l: 0, t: 0, r: 1, b: 1 }, view)).toBeNull();
  });
});

describe("controls", () => {
  it("moves through the zoom steps and stops at the ends", () => {
    expect(nextZoom(1, 1)).toBe(1.25);
    expect(nextZoom(1, -1)).toBe(0.75);
    expect(nextZoom(4, 1)).toBe(4);
    expect(nextZoom(0.5, -1)).toBe(0.5);
  });

  it("limits a page number to the document", () => {
    expect(parsePageNumber("7", 5)).toBe(5);
    expect(parsePageNumber("0", 5)).toBe(1);
    expect(parsePageNumber("x", 5)).toBeNull();
  });
});
