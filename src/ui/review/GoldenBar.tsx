import { useMutation } from "convex/react";
import { useState } from "react";
import { api } from "../../../convex/_generated/api";
import type { Id } from "../../../convex/_generated/dataModel";
import { COPY } from "../copy";
import { ReviewerField } from "../golden/ReviewerField";
import { useReviewer } from "../golden/reviewer";
import { shapeClass } from "../kit/Shape";

type Props = { jobId: Id<"jobs">; checked: string[] };

function reasonText(reason: string): string {
  const known: Record<string, string> = COPY.golden.reason;
  return known[reason] ?? reason;
}

export function GoldenBar({ jobId, checked }: Props) {
  const add = useMutation(api.golden.addFromReview);
  const reviewer = useReviewer();
  const [note, setNote] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function onAdd() {
    setBusy(true);
    setError(null);
    setNote(null);
    try {
      const res = await add({ jobId, paths: checked, reviewer });
      const skipped = res.skipped.map((s) => `${s.path} (${reasonText(s.reason)})`);
      const saved = `${COPY.golden.added}: ${res.added + res.updated}.`;
      setNote(skipped.length > 0 ? `${saved} ${COPY.golden.skipped}: ${skipped.join(", ")}.` : saved);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  const none = checked.length === 0;
  const unnamed = reviewer.trim() === "";
  return (
    <div className="golden-bar">
      <ReviewerField />
      <div className="row">
        <button type="button" className={shapeClass("cut", true, "btn primary")} disabled={busy || none || unnamed} onClick={() => void onAdd()}>
          {COPY.golden.add} ({checked.length} {COPY.golden.addCount})
        </button>
        {none && <span className="muted">{COPY.golden.addNone}</span>}
        {!none && unnamed && <span className="muted">{COPY.golden.reviewerNeeded}</span>}
      </div>
      {note && <p role="status" className="ok-note">{note}</p>}
      {error && <p role="alert" className="error">{error}</p>}
    </div>
  );
}
