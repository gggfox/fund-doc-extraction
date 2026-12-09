import { Link } from "@tanstack/react-router";
import { useQuery } from "convex/react";
import { api } from "../../convex/_generated/api";
import { Badge } from "./Badge";
import { COPY } from "./copy";
import { formatTime } from "./format";

export function RunsPage() {
  const runs = useQuery(api.views.runs);
  function content() {
    if (runs === undefined) return <p role="status">Loading...</p>;
    if (runs.length === 0) return <p>No runs yet.</p>;
    return (
      <div className="table-wrap">
        <table>
          <caption className="visually-hidden">Extraction runs</caption>
          <thead>
            <tr>
              <th scope="col">Document</th>
              <th scope="col">Created</th>
              <th scope="col">Status</th>
              <th scope="col">Type</th>
              <th scope="col">prompt_version</th>
              <th scope="col">schema_version</th>
              <th scope="col">Issues</th>
              <th scope="col">Cost</th>
            </tr>
          </thead>
          <tbody>
            {runs.map((r) => (
              <tr key={r._id}>
                <th scope="row">
                  <Link to="/documents/$id" params={{ id: r.jobId }}>{r.filename}</Link>
                </th>
                <td>{formatTime(r._creationTime)}</td>
                <td><Badge value={r.status} /></td>
                <td>{r.docType}</td>
                <td><code>{r.promptVersion}</code></td>
                <td><code>{r.schemaVersion}</code></td>
                <td>{r.issueCount}</td>
                <td title={r.usage.costNote}>{r.usage.costUsd === null ? "unknown" : `$${r.usage.costUsd.toFixed(4)}`}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    );
  }
  return (
    <>
      <h1>{COPY.headings.runs}</h1>
      <p className="muted">Runs are immutable. A correction does not change a run.</p>
      {content()}
    </>
  );
}
