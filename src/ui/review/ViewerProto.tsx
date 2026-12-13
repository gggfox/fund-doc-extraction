import { useQuery } from "convex/react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { GlobalWorkerOptions, getDocument, type PDFDocumentProxy } from "pdfjs-dist";
import workerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";
import { highlightQuote } from "../../lib/highlight";
import type { Evidence, EvidenceBox } from "../../lib/types";
import { api } from "../../../convex/_generated/api";
import type { Doc, Id } from "../../../convex/_generated/dataModel";

GlobalWorkerOptions.workerSrc = workerUrl;

export type ProtoProps = {
  jobId: Id<"jobs">;
  pages: Doc<"pages">[] | undefined;
  evidence: Evidence | null;
  box: EvidenceBox | null;
};

const PROTO_TEXT = {
  zoomIn: "Zoom in",
  zoomOut: "Zoom out",
  prev: "Previous page",
  next: "Next page",
  page: "Page",
  loading: "Loading",
  noEvidence: "This field has no evidence. The viewer does not move.",
};

type Rect = { l: number; t: number; w: number; h: number };

function words(quote: string): string[] {
  return quote.toLowerCase().split(/\s+/).filter((w) => w.length > 2);
}

async function drawPage(pdf: PDFDocumentProxy, n: number, scale: number, canvas: HTMLCanvasElement): Promise<void> {
  const page = await pdf.getPage(n);
  const viewport = page.getViewport({ scale });
  canvas.width = viewport.width;
  canvas.height = viewport.height;
  const ctx = canvas.getContext("2d");
  if (ctx) await page.render({ canvas, canvasContext: ctx, viewport }).promise;
}

async function matchRects(pdf: PDFDocumentProxy, n: number, scale: number, quote: string): Promise<Rect[]> {
  const page = await pdf.getPage(n);
  const viewport = page.getViewport({ scale });
  const wanted = words(quote);
  const content = await page.getTextContent();
  const rects: Rect[] = [];
  for (const item of content.items) {
    if (!("str" in item) || item.str.trim() === "") continue;
    if (!words(item.str).some((w) => wanted.includes(w))) continue;
    const [, , , , x, y] = item.transform;
    rects.push({ l: (x ?? 0) * scale, t: viewport.height - ((y ?? 0) + item.height) * scale, w: item.width * scale, h: item.height * scale * 1.2 });
  }
  return rects;
}

function usePdf(jobId: Id<"jobs">): PDFDocumentProxy | null {
  const url = useQuery(api.views.pdfUrl, { jobId });
  const [pdf, setPdf] = useState<PDFDocumentProxy | null>(null);
  useEffect(() => {
    if (!url) return;
    let alive = true;
    void getDocument({ url }).promise.then((d) => alive && setPdf(d));
    return () => {
      alive = false;
    };
  }, [url]);
  return pdf;
}

function PdfPage({ pdf, n, scale, evidence, box, markRef }: { pdf: PDFDocumentProxy; n: number; scale: number; evidence: Evidence | null; box: EvidenceBox | null; markRef: (el: HTMLDivElement | null) => void }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const [rects, setRects] = useState<Rect[]>([]);
  const here = evidence?.page === n;
  const quote = here ? evidence.quote : null;
  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    void drawPage(pdf, n, scale, canvas);
  }, [pdf, n, scale]);
  useEffect(() => {
    if (!quote) return setRects([]);
    void matchRects(pdf, n, scale, quote).then(setRects);
  }, [pdf, n, scale, quote]);
  const bboxRect = here && box && box.page === n ? [{ l: box.l * scale, t: box.t * scale, w: (box.r - box.l) * scale, h: (box.b - box.t) * scale }] : [];
  const shown = bboxRect.length > 0 ? bboxRect : rects;
  return (
    <div className="proto-pdfpage" data-page={n}>
      <canvas ref={ref} />
      {shown.map((r, i) => (
        <div key={i} className="proto-hl" ref={i === 0 ? markRef : undefined} style={{ left: r.l, top: r.t, width: r.w, height: r.h }} />
      ))}
    </div>
  );
}

export function ProtoPdf(props: ProtoProps) {
  const pdf = usePdf(props.jobId);
  const [scale, setScale] = useState(1.2);
  const hl = useRef<HTMLDivElement | null>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const page = props.evidence?.page;
  useEffect(() => {
    const t = window.setTimeout(() => {
      const root = scroller.current;
      const target = hl.current ?? root?.querySelector(`[data-page="${page ?? 0}"]`);
      target?.scrollIntoView({ block: "center", behavior: "smooth" });
    }, 600);
    return () => window.clearTimeout(t);
  }, [page, props.evidence?.quote, pdf]);
  if (!pdf) return <p className="paper-empty">{PROTO_TEXT.loading}</p>;
  return (
    <div className="proto-viewer">
      <div className="proto-bar" role="toolbar">
        <button type="button" onClick={() => setScale((s) => Math.max(0.6, s - 0.2))}>{PROTO_TEXT.zoomOut}</button>
        <span>{Math.round(scale * 100)}%</span>
        <button type="button" onClick={() => setScale((s) => Math.min(3, s + 0.2))}>{PROTO_TEXT.zoomIn}</button>
        {!props.evidence && <span className="muted">{PROTO_TEXT.noEvidence}</span>}
      </div>
      <div className="proto-scroll" ref={scroller} tabIndex={0}>
        {Array.from({ length: pdf.numPages }, (_, i) => (
          <PdfPage key={i} pdf={pdf} n={i + 1} scale={scale} evidence={props.evidence} box={props.box} markRef={(el) => { if (props.evidence?.page === i + 1) hl.current = el; }} />
        ))}
      </div>
    </div>
  );
}

function TextPage({ page, quote, markRef }: { page: Doc<"pages">; quote: string | null; markRef: (el: HTMLElement | null) => void }) {
  const segments = highlightQuote(page.text, quote);
  return (
    <section className="paper proto-textpage" data-page={page.page} aria-label={`${PROTO_TEXT.page} ${page.page}`}>
      <h3 className="paper-head">{PROTO_TEXT.page} {page.page}</h3>
      <pre className="page-text">
        {segments.map((s, i) => (s.match ? <mark key={i} className="beam-mark" ref={markRef}>{s.text}</mark> : <span key={i}>{s.text}</span>))}
      </pre>
    </section>
  );
}

export function ProtoText({ pages, evidence }: ProtoProps) {
  const mark = useRef<HTMLElement | null>(null);
  const scroller = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const t = window.setTimeout(() => {
      const target = mark.current ?? scroller.current?.querySelector(`[data-page="${evidence?.page ?? 0}"]`);
      target?.scrollIntoView({ block: "center", behavior: "smooth" });
    }, 300);
    return () => window.clearTimeout(t);
  }, [evidence?.page, evidence?.quote, pages]);
  if (!pages) return <p className="paper-empty">{PROTO_TEXT.loading}</p>;
  return (
    <div className="proto-scroll" ref={scroller} tabIndex={0}>
      {pages.map((p) => (
        <TextPage key={p.page} page={p} quote={evidence?.page === p.page ? evidence.quote : null} markRef={(el) => { if (evidence?.page === p.page) mark.current = el; }} />
      ))}
    </div>
  );
}

export function ProtoStrip({ pages, evidence }: ProtoProps) {
  const [manual, setManual] = useState<number | null>(null);
  useEffect(() => setManual(null), [evidence?.page, evidence?.quote]);
  if (!pages) return <p className="paper-empty">{PROTO_TEXT.loading}</p>;
  const current = manual ?? evidence?.page ?? 1;
  const row = pages.find((p) => p.page === current);
  const last = pages.length;
  return (
    <div className="proto-split">
      <ol className="proto-strip" aria-label={PROTO_TEXT.page}>
        {pages.map((p) => (
          <li key={p.page}>
            <button type="button" aria-current={p.page === current} className={evidence?.page === p.page ? "has-ev" : undefined} onClick={() => setManual(p.page)}>
              <span className="thumb">{p.text.slice(0, 60)}</span>
              <span>{p.page}</span>
            </button>
          </li>
        ))}
      </ol>
      <div className="proto-main">
        <div className="proto-bar" role="toolbar">
          <button type="button" disabled={current <= 1} onClick={() => setManual(current - 1)}>{PROTO_TEXT.prev}</button>
          <span>{current} / {last}</span>
          <button type="button" disabled={current >= last} onClick={() => setManual(current + 1)}>{PROTO_TEXT.next}</button>
        </div>
        {row && <TextPage page={row} quote={evidence?.page === row.page ? evidence.quote : null} markRef={() => undefined} />}
      </div>
    </div>
  );
}

function variant(): string {
  return typeof window === "undefined" ? "" : (new URLSearchParams(window.location.search).get("v") ?? "");
}

export function ProtoSwitch(props: ProtoProps & { children: ReactNode }) {
  const v = variant();
  if (v === "a") return <ProtoPdf {...props} />;
  if (v === "b") return <ProtoText {...props} />;
  if (v === "c") return <ProtoStrip {...props} />;
  return props.children;
}
