import { useMutation } from "convex/react";
import { useId, useState } from "react";
import { formatValue, parseCorrection, type ReviewItem } from "../../lib/reviewQueue";
import { api } from "../../../convex/_generated/api";
import type { Id } from "../../../convex/_generated/dataModel";
import { COPY } from "../copy";
import { formatConfidence } from "../format";
import { shapeClass } from "../kit/Shape";
import { issueText } from "./issueText";

type Props = { jobId: Id<"jobs">; item: ReviewItem; checked: boolean; onShow: () => void; onChecked: (checked: boolean) => void };

export function FieldEditor({ jobId, item, checked, onShow, onChecked }: Props) {
  const correct = useMutation(api.review.correct);
  const [text, setText] = useState(formatValue(item.field.value));
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const inputId = useId();
  const errorId = useId();
  const { evidence } = item.field;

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
    <div className="fedit">
      {evidence ? (
        <blockquote className="fquote">
          <q>{evidence.quote}</q>
          <footer className="muted">
            {COPY.review.page} {evidence.page}. {COPY.review.confidence} {formatConfidence(item.field.confidence)}
          </footer>
        </blockquote>
      ) : (
        <p className="muted">{COPY.review.noEvidence}</p>
      )}
      <button type="button" className={shapeClass("cut", true, "btn viewer-show")} onClick={onShow}>{COPY.viewer.show}</button>
      {item.issues.length > 0 && (
        <ul className="issues" aria-label={`${COPY.detail.issues}: ${item.path}`}>
          {item.issues.map((i, n) => <li key={n}>{issueText(i)}</li>)}
        </ul>
      )}
      <label htmlFor={inputId}>{COPY.review.value}</label>
      <input id={inputId} value={text} onChange={(e) => setText(e.target.value)} aria-invalid={error ? true : undefined} aria-describedby={error ? errorId : undefined} />
      {error && <p id={errorId} role="alert" className="error">{error}</p>}
      <div className="row">
        <button type="button" className={shapeClass("cut", true, "btn primary")} disabled={busy} onClick={onCorrect}>
          {COPY.review.save}
        </button>
        <button
          type="button"
          className={shapeClass("cut", true, "btn")}
          disabled={busy || item.field.value === null}
          onClick={() => void save(item.field.value)}
        >
          {COPY.review.approveValue}
        </button>
      </div>
      <label className="check">
        <input type="checkbox" checked={checked} onChange={(e) => onChecked(e.target.checked)} />
        {COPY.review.checked}
      </label>
    </div>
  );
}
