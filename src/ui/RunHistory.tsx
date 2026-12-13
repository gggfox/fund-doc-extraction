import { Link } from "@tanstack/react-router";
import { useQuery } from "convex/react";
import { CONFIG } from "../config";
import { api } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";
import { Badge } from "./Badge";
import { COPY } from "./copy";
import { formatTime } from "./format";
import { Panel } from "./kit/Panel";
import { shapeClass } from "./kit/Shape";

export function RunHistory({ jobId }: { jobId: Id<"jobs"> }) {
  const runs = useQuery(api.views.runsForJob, { jobId });
  return (
    <Panel title={COPY.history.panel}>
      <p className="muted">{COPY.history.lede}</p>
      {runs === undefined && <p role="status">{COPY.runs.loading}</p>}
      {runs?.length === 0 && <p>{COPY.history.empty}</p>}
      {runs && runs.length > 0 && (
        <ol className="run-list" aria-label={COPY.history.panel}>
          {runs.map((r, i) => {
            const before = runs[i + 1];
            return (
              <li key={r._id} className={shapeClass("cut", false, "run-row")}>
                <span className="run-main">
                  <span className="run-time">{formatTime(r._creationTime)}</span>
                  {i === 0 && <span className="pill run">{COPY.history.latest}</span>}
                  <Badge value={r.status} />
                </span>
                <span className="run-meta">
                  <code>{r.promptVersion}</code>
                  <code>{COPY.history.schema(r.schemaVersion)}</code>
                  <code>{r.models.extract}</code>
                </span>
                {before ? (
                  <Link className={shapeClass("cut", true, "btn")} to="/compare" search={{ a: before._id, b: r._id }}>
                    {COPY.history.compare}
                    <span className="visually-hidden"> ({COPY.history.compareFor} {formatTime(r._creationTime)})</span>
                  </Link>
                ) : (
                  <span className="muted">{COPY.history.only}</span>
                )}
              </li>
            );
          })}
        </ol>
      )}
      {runs && runs.length >= CONFIG.limits.listRuns && <p className="muted hint">{COPY.history.limit}</p>}
    </Panel>
  );
}
