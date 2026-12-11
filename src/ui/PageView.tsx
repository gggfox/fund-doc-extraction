import type { Ref } from "react";
import { highlightQuote } from "../lib/highlight";
import type { Sheet } from "../lib/pageLayout";
import { COPY } from "./copy";

export type PageViewProps = {
  page: number;
  text: string;
  quote: string | null;
  scrollRef?: Ref<HTMLDivElement>;
  markRef?: Ref<HTMLElement>;
  sheet?: Sheet | null;
};

function PageSheet({ sheet }: { sheet: Sheet }) {
  const { page, width, height, blocks, box } = sheet;
  return (
    <figure className="sheet">
      <svg
        className="sheet-svg"
        viewBox={`0 0 ${width} ${height}`}
        role="img"
        aria-label={box ? `${COPY.review.boxOn} ${page}` : `${COPY.review.boxNone} ${page}`}
        preserveAspectRatio="xMidYMin meet"
      >
        <rect className="sheet-page" x={0} y={0} width={width} height={height} />
        {blocks.map((b, i) => (
          <rect key={i} className="sheet-block" x={b.l} y={b.t} width={b.r - b.l} height={b.b - b.t} />
        ))}
        {box && <rect className="sheet-box" x={box.l} y={box.t} width={box.r - box.l} height={box.b - box.t} />}
      </svg>
      <figcaption className="sheet-cap">{box ? `${COPY.review.boxOn} ${page}` : COPY.review.boxNone}</figcaption>
    </figure>
  );
}

export function PageView({ page, text, quote, scrollRef, markRef, sheet }: PageViewProps) {
  const segments = highlightQuote(text, quote);
  const hit = segments.some((s) => s.match);
  return (
    <section aria-label={`${COPY.review.page} ${page}`} className="paper">
      <h3 className="paper-head">
        {COPY.review.page} {page}
      </h3>
      {quote && !hit && <p className="paper-note">{COPY.review.quoteMissing}</p>}
      {sheet && <PageSheet sheet={sheet} />}
      <div className="page-scroll" ref={scrollRef} role="region" aria-label={COPY.review.pageRegion} tabIndex={0}>
        <pre className="page-text">
          {segments.map((s, i) =>
            s.match ? (
              <mark key={i} className="beam-mark" ref={markRef}>
                {s.text}
              </mark>
            ) : (
              <span key={i}>{s.text}</span>
            ),
          )}
        </pre>
      </div>
    </section>
  );
}
