import { highlightQuote } from "../lib/highlight";

export function PageView({ page, text, quote }: { page: number; text: string; quote: string | null }) {
  const segments = highlightQuote(text, quote);
  const hit = segments.some((s) => s.match);
  return (
    <section aria-labelledby="page-heading" className="card">
      <h3 id="page-heading">Page {page}</h3>
      {quote && !hit && <p className="muted">The quote was not found in this page text.</p>}
      <pre className="page-text">
        {segments.map((s, i) => (s.match ? <mark key={i}>{s.text}</mark> : <span key={i}>{s.text}</span>))}
      </pre>
    </section>
  );
}
