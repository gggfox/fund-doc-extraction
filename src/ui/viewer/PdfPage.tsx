import type { PDFPageProxy } from "pdfjs-dist";
import { useEffect, useRef, useState, type Ref } from "react";
import { CONFIG } from "../../config";
import type { PageRect } from "../../lib/pdfText";
import type { PageBox } from "../../lib/viewerLayout";
import { COPY } from "../copy";
import type { CssVars } from "../kit/cssVars";

type Props = {
  page: PDFPageProxy;
  count: number;
  box: PageBox;
  scale: number;
  near: boolean;
  rects: readonly PageRect[];
  markRef: Ref<HTMLElement> | undefined;
};

const SETTLE_MS = 80;

async function settled(signal: AbortSignal): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, SETTLE_MS));
  signal.throwIfAborted();
}

async function drawPage(page: PDFPageProxy, scale: number, signal: AbortSignal): Promise<HTMLCanvasElement> {
  await settled(signal);
  const viewport = page.getViewport({ scale });
  const pixels = viewport.width * viewport.height;
  const density = Math.min(window.devicePixelRatio || 1, Math.sqrt(CONFIG.limits.viewerMaxCanvasPixels / pixels));
  const canvas = document.createElement("canvas");
  canvas.width = Math.floor(viewport.width * density);
  canvas.height = Math.floor(viewport.height * density);
  canvas.setAttribute("aria-hidden", "true");
  const task = page.render({ canvas, viewport, transform: [density, 0, 0, density, 0, 0] });
  signal.addEventListener("abort", () => task.cancel(), { once: true });
  await task.promise;
  return canvas;
}

async function drawText(page: PDFPageProxy, scale: number, signal: AbortSignal): Promise<HTMLDivElement> {
  await settled(signal);
  const [{ TextLayer }, textContentSource] = await Promise.all([import("pdfjs-dist"), page.getTextContent()]);
  signal.throwIfAborted();
  const container = document.createElement("div");
  container.className = "pdf-text";
  const layer = new TextLayer({ textContentSource, container, viewport: page.getViewport({ scale }) });
  signal.addEventListener("abort", () => layer.cancel(), { once: true });
  await layer.render();
  return container;
}

export function PdfPage({ page, count, box, scale, near, rects, markRef }: Props) {
  const paint = useRef<HTMLDivElement>(null);
  const [failed, setFailed] = useState(false);

  const style: CssVars = { ...box, "--total-scale-factor": scale };

  useEffect(() => {
    const host = paint.current;
    if (!host) return;
    if (!near) {
      host.replaceChildren();
      page.cleanup();
      return;
    }
    const abort = new AbortController();
    setFailed(false);
    Promise.all([drawPage(page, scale, abort.signal), drawText(page, scale, abort.signal)]).then(
      (layers) => {
        if (!abort.signal.aborted) host.replaceChildren(...layers);
      },
      () => {
        if (!abort.signal.aborted) setFailed(true);
      },
    );
    return () => abort.abort();
  }, [page, near, scale]);

  return (
    <div role="group" aria-label={COPY.viewer.pageOf(page.pageNumber, count)} className="pdf-page" data-page={page.pageNumber} style={style}>
      <div ref={paint} className="pdf-paint" />
      {failed && <p className="paper-empty">{COPY.viewer.pageFailed}</p>}
      {rects.map((r, i) => (
        <mark
          key={i}
          ref={i === 0 ? markRef : undefined}
          className="pdf-mark"
          aria-hidden="true"
          style={{ left: `${r.l * 100}%`, top: `${r.t * 100}%`, width: `${(r.r - r.l) * 100}%`, height: `${(r.b - r.t) * 100}%` }}
        />
      ))}
    </div>
  );
}
