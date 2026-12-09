import type { Ref } from "react";
import { highlightQuote } from "../lib/highlight";
import { COPY } from "./copy";

export type PageViewProps = {
  page: number;
  text: string;
  quote: string | null;
  scrollRef?: Ref<HTMLDivElement>;
  markRef?: Ref<HTMLElement>;
};

export function PageView({ page, text, quote, scrollRef, markRef }: PageViewProps) {
  const segments = highlightQuote(text, quote);
  const hit = segments.some((s) => s.match);
  return (
    <section aria-label={`${COPY.review.page} ${page}`} className="paper">
      <h3 className="paper-head">
        {COPY.review.page} {page}
      </h3>
      {quote && !hit && <p className="paper-note">{COPY.review.quoteMissing}</p>}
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
