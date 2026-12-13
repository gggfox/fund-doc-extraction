import { useMutation, useQuery } from "convex/react";
import { useState } from "react";
import { formatValue } from "../../lib/reviewQueue";
import { api } from "../../../convex/_generated/api";
import type { Doc } from "../../../convex/_generated/dataModel";
import { COPY } from "../copy";
import { formatTime } from "../format";
import { Pill } from "../kit/Pill";
import { Shape, shapeClass } from "../kit/Shape";
import { ReviewerField } from "./ReviewerField";
import { useReviewer } from "./reviewer";

type Filter = "all" | "draft" | "verified";

const filters = (): { id: Filter; label: string }[] => [
  { id: "all", label: COPY.golden.all },
  { id: "draft", label: COPY.golden.draft },
  { id: "verified", label: COPY.golden.verified },
];

const verifiedArg = (f: Filter) => (f === "all" ? undefined : f === "verified");

function errorText(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

function Provenance({ row }: { row: Doc<"goldenLabels"> }) {
  if (row.verified) {
    return (
      <span className="muted">
        {COPY.golden.verifiedBy} {row.verifiedBy ?? "?"} {COPY.golden.on} {formatTime(row.verifiedAt ?? row._creationTime)}
      </span>
    );
  }
  return (
    <span className="muted">
      {COPY.golden.addedBy} {row.createdBy} {COPY.golden.on} {formatTime(row.createdAt)}
    </span>
  );
}

function LabelRow({ row, onError }: { row: Doc<"goldenLabels">; onError: (message: string | null) => void }) {
  const setVerified = useMutation(api.golden.setVerified);
  const remove = useMutation(api.golden.remove);
  const reviewer = useReviewer();
  const [busy, setBusy] = useState(false);

  async function run(action: () => Promise<unknown>) {
    setBusy(true);
    onError(null);
    try {
      await action();
    } catch (e) {
      onError(errorText(e));
    } finally {
      setBusy(false);
    }
  }

  const disabled = busy || reviewer.trim() === "";
  return (
    <Shape as="li" kind="cut" className={row.verified ? "label-row is-verified" : "label-row"}>
      <div className="label-main">
        <code className="label-path">{row.path}</code>
        {row.verified ? <Pill tone="ok" icon="check">{COPY.golden.verified}</Pill> : <Pill tone="review" icon="person">{COPY.golden.draft}</Pill>}
      </div>
      <p className="label-value">
        <span className="lab">{COPY.golden.value}</span> {row.status === "not_found" ? COPY.golden.notFound : formatValue(row.value) || "-"}
      </p>
      {row.quote !== undefined && (
        <p className="label-quote muted">
          <span className="lab">{COPY.golden.pageAbbr} {row.page}</span> <q>{row.quote}</q>
        </p>
      )}
      <p className="label-meta"><Provenance row={row} /></p>
      <div className="row">
        <button
          type="button"
          className={shapeClass("cut", true, "btn")}
          disabled={disabled}
          onClick={() => void run(() => setVerified({ labelId: row._id, verified: !row.verified, reviewer }))}
        >
          {row.verified ? COPY.golden.unverify : COPY.golden.verify}
        </button>
        {!row.verified && (
          <button type="button" className={shapeClass("cut", true, "btn")} disabled={disabled} onClick={() => void run(() => remove({ labelId: row._id, reviewer }))}>
            {COPY.golden.remove}
          </button>
        )}
      </div>
    </Shape>
  );
}

export function LabelList({ sample }: { sample?: string }) {
  const [filter, setFilter] = useState<Filter>("all");
  const [error, setError] = useState<string | null>(null);
  const verified = verifiedArg(filter);
  const rows = useQuery(api.golden.list, { ...(sample === undefined ? {} : { sample }), ...(verified === undefined ? {} : { verified }) });
  return (
    <div className="labels">
      <div className="label-tools">
        <div role="group" aria-label={COPY.golden.filter} className="seg">
          {filters().map((f) => (
            <button key={f.id} type="button" aria-pressed={filter === f.id} onClick={() => setFilter(f.id)}>
              {f.label}
            </button>
          ))}
        </div>
        <ReviewerField />
      </div>
      {error && <p role="alert" className="error">{error}</p>}
      {rows === undefined && <p role="status">{COPY.review.loading}</p>}
      {rows?.length === 0 && <p>{COPY.golden.empty}</p>}
      {rows && rows.length > 0 && (
        <ul className="label-grid" aria-label={COPY.golden.labels}>
          {rows.map((r) => <LabelRow key={r._id} row={r} onError={setError} />)}
        </ul>
      )}
      <p className="muted hint">{COPY.golden.limit}</p>
    </div>
  );
}
