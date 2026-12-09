import { Link } from "@tanstack/react-router";
import { useQuery } from "convex/react";
import { useState } from "react";
import { ClassificationSchema, parseIssues, type Evidence } from "../lib/types";
import { collectFields } from "../lib/verify";
import { api } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";
import { Badge } from "./Badge";
import { COPY } from "./copy";
import { FieldsTable } from "./FieldsTable";
import { formatConfidence } from "./format";
import { Panel } from "./kit/Panel";
import { PageView } from "./PageView";

function classificationOf(raw: unknown) {
  const parsed = ClassificationSchema.safeParse(raw);
  return parsed.success ? parsed.data : undefined;
}

export function DocumentDetailPage({ jobId }: { jobId: Id<"jobs"> }) {
  const job = useQuery(api.jobs.get, { jobId });
  const pages = useQuery(api.views.pages, { jobId });
  const [selected, setSelected] = useState<string | null>(null);
  if (job === undefined) return <p role="status">{COPY.review.loading}</p>;
  if (job === null) return <p>{COPY.detail.notFound} <Link to="/">{COPY.detail.back}</Link></p>;

  const issues = parseIssues(job.issues);
  const fields = collectFields(job.fields);
  const evidence = fields.find(([p]) => p === selected)?.[1].evidence ?? null;
  const classification = classificationOf(job.classification);

  return (
    <>
      <p><Link to="/">{COPY.detail.documents}</Link> / {job.filename}</p>
      <h1>{job.filename}</h1>
      <dl className="meta-list">
        <dt>{COPY.detail.status}</dt><dd><Badge value={job.status} /></dd>
        <dt>{COPY.detail.type}</dt>
        <dd>{job.docType ?? "-"}{classification && ` (${COPY.detail.confidence} ${formatConfidence(classification.confidence)})`}</dd>
        <dt>{COPY.detail.cost}</dt>
        <dd title={job.usage?.costNote}>{job.usage?.costUsd == null ? COPY.detail.unknown : `$${job.usage.costUsd.toFixed(4)}`}</dd>
      </dl>
      {job.error && <p role="alert" className="error">{job.error}</p>}
      <div className="stack">
        {issues.length > 0 && (
          <Panel title={COPY.detail.issues}>
            <ul className="issues">
              {issues.map((i, n) => <li key={n}>{i.path}: {i.message}</li>)}
            </ul>
          </Panel>
        )}
        <Panel title={COPY.detail.fields}>
          <FieldsTable fields={job.fields} issues={issues} selected={selected} onSelect={setSelected} />
        </Panel>
        {selected && (
          <Panel title={COPY.review.evidence} tabWidth={220}>
            <EvidencePanel path={selected} evidence={evidence} pages={pages} />
          </Panel>
        )}
      </div>
    </>
  );
}

type Pages = { page: number; text: string }[] | undefined;

function EvidencePanel({ path, evidence, pages }: { path: string; evidence: Evidence | null; pages: Pages }) {
  const pageText = evidence ? pages?.find((p) => p.page === evidence.page)?.text : undefined;
  if (!evidence) return <p aria-live="polite">{COPY.detail.noEvidence}</p>;
  return (
    <div aria-live="polite">
      <h3>{COPY.detail.evidence} {path}</h3>
      <blockquote>{evidence.quote}</blockquote>
      {pageText !== undefined ? (
        <PageView page={evidence.page} text={pageText} quote={evidence.quote} />
      ) : (
        <p className="muted">{pages === undefined ? COPY.detail.loadingPage : COPY.review.pageMissing}</p>
      )}
    </div>
  );
}
