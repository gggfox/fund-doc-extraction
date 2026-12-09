import { Link } from "@tanstack/react-router";
import { useQuery } from "convex/react";
import { useState } from "react";
import { ClassificationSchema, parseIssues, type Evidence } from "../lib/types";
import { collectFields } from "../lib/verify";
import { api } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";
import { Badge } from "./Badge";
import { FieldsTable } from "./FieldsTable";
import { PageView } from "./PageView";
import { formatConfidence } from "./format";

function classificationOf(raw: unknown) {
  const parsed = ClassificationSchema.safeParse(raw);
  return parsed.success ? parsed.data : undefined;
}

export function DocumentDetailPage({ jobId }: { jobId: Id<"jobs"> }) {
  const job = useQuery(api.jobs.get, { jobId });
  const pages = useQuery(api.views.pages, { jobId });
  const [selected, setSelected] = useState<string | null>(null);
  if (job === undefined) return <p role="status">Loading...</p>;
  if (job === null) return <p>Document not found. <Link to="/">Back to documents</Link></p>;

  const issues = parseIssues(job.issues);
  const fields = collectFields(job.fields);
  const field = fields.find(([p]) => p === selected)?.[1];
  const evidence = field?.evidence ?? null;
  const classification = classificationOf(job.classification);

  return (
    <>
      <p><Link to="/">Documents</Link> / {job.filename}</p>
      <h1>{job.filename}</h1>
      <dl className="meta">
        <dt>Status</dt><dd><Badge value={job.status} /></dd>
        <dt>Type</dt>
        <dd>{job.docType ?? "-"}{classification && ` (confidence ${formatConfidence(classification.confidence)})`}</dd>
        <dt>Cost</dt><dd title={job.usage?.costNote}>{job.usage?.costUsd == null ? "unknown" : `$${job.usage.costUsd.toFixed(4)}`}</dd>
      </dl>
      {job.error && <p role="alert" className="error">{job.error}</p>}
      {issues.length > 0 && (
        <ul className="issues" aria-label="Issues">
          {issues.map((i, n) => <li key={n}>{i.path}: {i.message}</li>)}
        </ul>
      )}
      <h2>Fields</h2>
      <FieldsTable fields={job.fields} issues={issues} selected={selected} onSelect={setSelected} />
      {selected && <EvidencePanel path={selected} evidence={evidence} pages={pages} />}
    </>
  );
}

type Pages = { page: number; text: string }[] | undefined;

function EvidencePanel({ path, evidence, pages }: { path: string; evidence: Evidence | null; pages: Pages }) {
  const pageText = evidence ? pages?.find((p) => p.page === evidence.page)?.text : undefined;
  return (
    <section className="card" aria-live="polite" aria-labelledby="evidence-heading">
      <h2 id="evidence-heading">Evidence for {path}</h2>
      {evidence ? (
        <>
          <blockquote>{evidence.quote}</blockquote>
          <p>Page {evidence.page}</p>
          {pageText !== undefined ? (
            <PageView page={evidence.page} text={pageText} quote={evidence.quote} />
          ) : (
            <p className="muted">{pages === undefined ? "Loading page..." : "Page text is not available."}</p>
          )}
        </>
      ) : (
        <p>This field has no evidence.</p>
      )}
    </section>
  );
}
