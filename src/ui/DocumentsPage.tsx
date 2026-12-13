import { Link } from "@tanstack/react-router";
import { useQuery } from "convex/react";
import { api } from "../../convex/_generated/api";
import { canRescan } from "../lib/scanFault";
import { Badge } from "./Badge";
import { COPY } from "./copy";
import { formatTime } from "./format";
import { ShortName } from "./kit/ShortName";
import { TabbedPanel } from "./kit/TabbedPanel";
import { RetryButton } from "./RetryButton";
import { UploadPanel } from "./UploadPanel";

export function DocumentsPage() {
  const jobs = useQuery(api.jobs.list);
  function content() {
    if (jobs === undefined) return <p role="status">Loading...</p>;
    if (jobs.length === 0) return <p>No documents yet. Upload a PDF to start.</p>;
    return (
      <div className="table-wrap">
        <table className="docs-table">
          <caption className="visually-hidden">{COPY.headings.documents}</caption>
          <thead>
            <tr>
              <th scope="col">File</th>
              <th scope="col">Status</th>
              <th scope="col">Type</th>
              <th scope="col">Created</th>
            </tr>
          </thead>
          <tbody>
            {jobs.map((j) => (
              <tr key={j._id}>
                <th scope="row">
                  <Link to="/documents/$id" params={{ id: j._id }} title={j.filename}><ShortName name={j.filename} /></Link>
                </th>
                <td>
                  <Badge value={j.status} errorCode={j.errorCode} />
                  {canRescan(j.status) && <RetryButton jobId={j._id} filename={j.filename} rescan />}
                </td>
                <td>{j.docType ?? <span className="muted">{COPY.docs.unclassified}</span>}</td>
                <td>{formatTime(j._creationTime)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    );
  }
  return (
    <>
      <h1>{COPY.headings.documents}</h1>
      <TabbedPanel
        label={COPY.headings.documents}
        tabs={[
          { id: "documents", label: COPY.docs.tabDocuments, content: content() },
          { id: "upload", label: COPY.upload.panel, content: <UploadPanel /> },
        ]}
      />
    </>
  );
}
