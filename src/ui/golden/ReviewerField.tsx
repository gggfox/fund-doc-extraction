import { useId } from "react";
import { COPY } from "../copy";
import { setReviewer, useReviewer } from "./reviewer";

export function ReviewerField() {
  const id = useId();
  const hint = useId();
  const name = useReviewer();
  return (
    <div className="reviewer">
      <label htmlFor={id}>{COPY.golden.reviewer}</label>
      <input id={id} value={name} maxLength={80} autoComplete="name" aria-describedby={hint} onChange={(e) => setReviewer(e.target.value)} />
      <span id={hint} className="muted hint">{COPY.golden.reviewerHint}</span>
    </div>
  );
}
