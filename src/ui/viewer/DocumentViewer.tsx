import type { PDFPageProxy } from "pdfjs-dist";
import { useCallback, useEffect, useMemo, useRef, useState, type Ref } from "react";
import type { Id } from "../../../convex/_generated/dataModel";
import type { PageRect } from "../../lib/pdfText";
import { COPY } from "../copy";
import { shapeClass } from "../kit/Shape";
import { evidenceText } from "./evidenceText";
import { PdfPage } from "./PdfPage";
import { useEvidence, type Finding, type Selection } from "./useEvidence";
import { usePdf, type PdfState } from "./usePdf";
import { useViewerScroll, type ViewerScroll } from "./useViewerScroll";
import { ViewerToolbar } from "./ViewerToolbar";

type Props = {
  jobId: Id<"jobs">;
  selection: Selection | null;
  startPage?: number | undefined;
  viewRef?: (view: HTMLDivElement | null) => void;
  markRef?: Ref<HTMLElement>;
  onBack: () => void;
};

const NO_PAGES: PDFPageProxy[] = [];
const NO_RECTS: PageRect[] = [];

function Problem({ state, onRetry }: { state: PdfState; onRetry: () => void }) {
  if (state.status === "unavailable") return <p className="paper-empty">{COPY.viewer.unavailable}</p>;
  if (state.status !== "failed") return null;
  return (
    <div className="paper-empty">
      <p role="alert">{state.signedOut ? COPY.viewer.signedOut : COPY.viewer.failed}</p>
      <button type="button" className={shapeClass("cut", true, "btn")} onClick={onRetry}>{COPY.viewer.retry}</button>
    </div>
  );
}

function statusText(state: PdfState, finding: Finding | null): string {
  if (state.status === "loading") return COPY.viewer.loading;
  if (state.status !== "ready") return "";
  return finding ? `${finding.path}: ${evidenceText(finding.located)}` : COPY.viewer.choose;
}

function useFollowEvidence(finding: Finding | null, selection: Selection | null, scroll: ViewerScroll, ready: boolean) {
  const { goToPage, goToRect } = scroll;
  useEffect(() => {
    if (!ready || !finding || finding.path !== selection?.path) return;
    const { located } = finding;
    if (located.kind === "shown" && located.rects[0]) goToRect(located.page, located.rects[0]);
    if (located.kind === "no_text" || located.kind === "not_found") goToPage(located.page);
  }, [finding, selection, ready, goToPage, goToRect]);
}

function useStartPage(startPage: number | undefined, ready: boolean, goToPage: (page: number) => void) {
  const done = useRef(false);
  useEffect(() => {
    if (!ready || done.current) return;
    done.current = true;
    if (startPage !== undefined) goToPage(startPage);
  }, [startPage, ready, goToPage]);
}

export function DocumentViewer({ jobId, selection, startPage, viewRef, markRef, onBack }: Props) {
  const { state, retry } = usePdf(jobId);
  const pages = state.status === "ready" ? state.pdf.pages : NO_PAGES;
  const [region, setRegion] = useState<HTMLDivElement | null>(null);
  const [zoom, setZoom] = useState(1);
  const finding = useEvidence(jobId, selection, pages);
  const shown = finding?.located.kind === "shown" ? finding.located : null;
  const focus = useMemo(() => (shown?.rects[0] ? { page: shown.page, rect: shown.rects[0] } : null), [shown]);
  const scroll = useViewerScroll(region, pages, zoom, focus);
  const { layout, near, goToPage } = scroll;
  const ready = pages.length > 0 && region !== null;
  useStartPage(startPage, ready, goToPage);
  useFollowEvidence(finding, selection, scroll, ready);

  const attach = useCallback(
    (el: HTMLDivElement | null) => {
      setRegion(el);
      viewRef?.(el);
    },
    [viewRef],
  );

  return (
    <div className="paper-col viewer">
      {ready && <ViewerToolbar current={near.current} count={pages.length} zoom={zoom} onPage={goToPage} onZoom={setZoom} />}
      <p role="status" className="paper-note">{statusText(state, finding)}</p>
      {state.status === "ready" && state.pdf.truncated && <p className="paper-note">{COPY.viewer.truncated(pages.length)}</p>}
      {selection && <button type="button" className={shapeClass("cut", true, "btn viewer-back")} onClick={onBack}>{COPY.viewer.back}</button>}
      <Problem state={state} onRetry={retry} />
      <div className="viewer-pages" ref={attach} role="region" aria-label={COPY.viewer.region} tabIndex={0} hidden={!ready && state.status !== "loading"}>
        <div className="viewer-canvas" style={{ width: layout.width, height: layout.height }}>
          {pages.map((page, i) => {
            const box = layout.pages[i];
            const n = i + 1;
            if (!box) return null;
            return <PdfPage key={n} page={page} count={pages.length} box={box} scale={layout.scale} near={n >= near.first && n <= near.last} rects={shown?.page === n ? shown.rects : NO_RECTS} markRef={markRef} />;
          })}
        </div>
      </div>
    </div>
  );
}
