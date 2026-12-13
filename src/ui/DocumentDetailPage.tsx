import { Link } from "@tanstack/react-router";
import { useQuery } from "convex/react";
import { useState } from "react";
import { ClassificationSchema, parseIssues, type Evidence } from "../lib/types";
import { canRescan } from "../lib/scanFault";
import { collectFields } from "../lib/verify";
import { api } from "../../convex/_generated/api";
import type { Doc, Id } from "../../convex/_generated/dataModel";
import { Badge } from "./Badge";
import { COPY } from "./copy";
import { ShortName } from "./kit/ShortName";
import { FieldsTable } from "./FieldsTable";
import { formatConfidence, formatUsd } from "./format";
import { Panel } from "./kit/Panel";
import { shapeClass } from "./kit/Shape";
import { TableBox } from "./kit/TableBox";
import { Tile } from "./kit/Tile";
import { PageView } from "./PageView";
import { ReferenceGraph } from "./ReferenceGraph";
import { RetryButton } from "./RetryButton";
import { RunHistory } from "./RunHistory";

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
      <nav aria-label={COPY.detail.breadcrumb} className="crumbs">
        <Link to="/">{COPY.detail.documents}</Link>
        <span aria-hidden="true">/</span>
        <span aria-current="page"><ShortName name={job.filename} /></span>
      </nav>
      <h1><ShortName name={job.filename} /></h1>
      <div className="row actions">
        <Link className={shapeClass("cut", true, "btn")} to="/pipeline" search={{ job: job._id }}>{COPY.detail.pipeline}</Link>
        {canRescan(job.status) && <RetryButton jobId={job._id} filename={job.filename} rescan />}
        {job.status === "needs_review" && <Link className={shapeClass("cut", true, "btn primary")} to="/review">{COPY.detail.review}</Link>}
      </div>
      <Summary job={job} confidence={classification ? formatConfidence(classification.confidence) : null} />
      {job.error && <p role="alert" className="error">{job.error}</p>}
      <div className="stack">
        {job.packetStatus && <PacketPanel jobId={jobId} status={job.packetStatus} />}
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
        <ReferenceGraph jobId={jobId} pages={pages} />
        <RunHistory jobId={jobId} />
      </div>
    </>
  );
}

function PacketPanel({ jobId, status }: { jobId: Id<"jobs">; status: string }) {
  const packet = useQuery(api.views.packetChildren, { jobId });
  return (
    <Panel title={COPY.detail.packet}>
      <p>{COPY.detail.packetStatus}: <Badge value={status} /></p>
      {packet === undefined ? (
        <p role="status">{COPY.review.loading}</p>
      ) : (
        <>
          <TableBox label={COPY.detail.packetChildren}>
            <table>
              <caption className="visually-hidden">{COPY.detail.packetChildren}</caption>
              <thead>
                <tr>
                  <th scope="col">{COPY.detail.packetFile}</th>
                  <th scope="col">{COPY.detail.packetPages}</th>
                  <th scope="col">{COPY.detail.status}</th>
                </tr>
              </thead>
              <tbody>
                {packet.rows.map((c) => (
                  <tr key={c.id}>
                    <th scope="row"><Link to="/documents/$id" params={{ id: c.id }}>{c.filename}</Link></th>
                    <td>{c.pages}</td>
                    <td><Badge value={c.status} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </TableBox>
          {packet.hidden > 0 && <p className="muted">{packet.hidden} {COPY.detail.packetMore}</p>}
        </>
      )}
    </Panel>
  );
}

function Summary({ job, confidence }: { job: Doc<"jobs">; confidence: string | null }) {
  const cost = job.usage?.costUsd;
  return (
    <div className="tiles four">
      <Tile label={COPY.detail.status} value={<Badge value={job.status} />} />
      <Tile label={COPY.detail.type} value={job.docType ?? "-"}>
        {confidence && <span className="sub">{COPY.detail.confidence} {confidence}</span>}
        {job.formVariant && <span className="sub">{COPY.detail.formVariant} {job.formVariant}</span>}
      </Tile>
      <Tile label={COPY.detail.pages} value={job.pageCount ?? "-"} />
      <Tile label={COPY.detail.cost} value={cost == null ? COPY.detail.unknown : formatUsd(cost)} />
    </div>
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
        <div className="paper-col"><PageView page={evidence.page} text={pageText} quote={evidence.quote} /></div>
      ) : (
        <p className="muted">{pages === undefined ? COPY.detail.loadingPage : COPY.review.pageMissing}</p>
      )}
    </div>
  );
}
