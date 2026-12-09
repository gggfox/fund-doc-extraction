import { Link } from "@tanstack/react-router";
import { useMutation, useQuery } from "convex/react";
import { useId, useState } from "react";
import { formatValue, parseCorrection, reviewItems, type ReviewItem } from "../lib/reviewQueue";
import type { Issue } from "../lib/types";
import { api } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";
import { Badge } from "./Badge";
import { COPY } from "./copy";
import { formatConfidence } from "./format";

export function ReviewPage() {
  const jobs = useQuery(api.jobs.list);
  if (jobs === undefined) return <p role="status">Loading...</p>;
  const queue = jobs
    .filter((j) => j.status === "needs_review")
    .map((j) => ({ job: j, items: reviewItems(j.fields, (j.issues ?? []) as Issue[]) }))
    .filter((q) => q.items.length > 0);
  return (
    <>
      <h1>{COPY.headings.review}</h1>
      {queue.length === 0 && <p>{COPY.review.empty}</p>}
      {queue.map(({ job, items }) => (
        <section key={job._id} className="card" aria-labelledby={`doc-${job._id}`}>
          <h2 id={`doc-${job._id}`}>
            <Link to="/documents/$id" params={{ id: job._id }}>{job.filename}</Link>
          </h2>
          <DocumentActions jobId={job._id} />
          <ul className="review-list">
            {items.map((item) => <ReviewRow key={item.path} jobId={job._id} item={item} />)}
          </ul>
        </section>
      ))}
    </>
  );
}

function DocumentActions({ jobId }: { jobId: Id<"jobs"> }) {
  const approve = useMutation(api.review.approve);
  const reject = useMutation(api.review.reject);
  const [error, setError] = useState<string | null>(null);

  async function run(action: typeof approve) {
    setError(null);
    try {
      await action({ jobId });
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }

  return (
    <div className="row">
      <button type="button" onClick={() => void run(approve)}>{COPY.review.approve}</button>
      <button type="button" className="secondary" onClick={() => void run(reject)}>Reject document</button>
      {error && <p role="alert" className="error">{error}</p>}
    </div>
  );
}

function ReviewRow({ jobId, item }: { jobId: Id<"jobs">; item: ReviewItem }) {
  const correct = useMutation(api.review.correct);
  const [text, setText] = useState(formatValue(item.field.value));
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const id = useId();

  async function save(value: unknown) {
    setBusy(true);
    setError(null);
    try {
      await correct({ jobId, path: item.path, value });
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  function onCorrect() {
    const parsed = parseCorrection(item.field.value, text);
    if (parsed.ok) void save(parsed.value);
    else setError(parsed.error);
  }

  return (
    <li className="review-row">
      <h3>{item.path} <Badge value={item.field.status} /></h3>
      <ul className="issues" aria-label={`Issues for ${item.path}`}>
        {item.issues.map((i, n) => <li key={n}>{i.message}</li>)}
      </ul>
      {item.field.evidence && (
        <p className="muted">Evidence, page {item.field.evidence.page}: <q>{item.field.evidence.quote}</q></p>
      )}
      <p className="muted">Confidence {formatConfidence(item.field.confidence)}</p>
      <div className="row">
        <label htmlFor={id}>Value</label>
        <input id={id} value={text} onChange={(e) => setText(e.target.value)} aria-invalid={error ? true : undefined} />
        <button type="button" disabled={busy} onClick={onCorrect}>Save correction</button>
        <button
          type="button"
          className="secondary"
          disabled={busy || item.field.value === null}
          onClick={() => void save(item.field.value)}
        >
          Approve value
        </button>
      </div>
      {error && <p role="alert" className="error">{error}</p>}
    </li>
  );
}
