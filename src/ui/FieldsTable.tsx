import { Fragment, type Ref } from "react";
import type { Evidence, Issue } from "../lib/types";
import { collectFields } from "../lib/verify";
import { formatValue } from "../lib/reviewQueue";
import { Badge } from "./Badge";
import { COPY } from "./copy";
import { formatConfidence } from "./format";
import { Pill } from "./kit/Pill";
import { shapeClass } from "./kit/Shape";

const COLUMNS = 5;

function EvidenceRow({ evidence }: { evidence: Evidence | null }) {
  return (
    <tr className="selected">
      <td colSpan={COLUMNS}>
        {evidence ? (
          <blockquote className="fquote">
            <q>{evidence.quote}</q>
            <footer className="muted">{COPY.review.page} {evidence.page}</footer>
          </blockquote>
        ) : (
          <span className="muted">{COPY.review.noEvidence}</span>
        )}
      </td>
    </tr>
  );
}

export function FieldsTable({
  fields,
  issues,
  selected,
  rowRef,
  onSelect,
}: {
  fields: unknown;
  issues: Issue[];
  selected: string | null;
  rowRef?: Ref<HTMLButtonElement>;
  onSelect: (path: string) => void;
}) {
  const rows = collectFields(fields);
  const failing = new Set(issues.map((i) => i.path));
  if (rows.length === 0) return <p>{COPY.review.noFields}</p>;
  return (
    <div className="table-wrap" role="region" aria-label={COPY.detail.tableHelp} tabIndex={0}>
      <table>
        <caption className="visually-hidden">{COPY.detail.tableHelp}</caption>
        <thead>
          <tr>
            <th scope="col">{COPY.detail.field}</th>
            <th scope="col">{COPY.detail.value}</th>
            <th scope="col">{COPY.detail.statusCol}</th>
            <th scope="col">{COPY.detail.confidenceCol}</th>
            <th scope="col">{COPY.detail.checks}</th>
          </tr>
        </thead>
        <tbody>
          {rows.map(([path, f]) => (
            <Fragment key={path}>
            <tr className={path === selected ? "selected" : undefined}>
              <th scope="row">
                <button type="button" ref={path === selected ? rowRef : undefined} className={shapeClass("cut", true, "fpick")} aria-pressed={path === selected} onClick={() => onSelect(path)}>
                  {path}
                </button>
              </th>
              <td>{formatValue(f.value) || "-"}</td>
              <td><Badge value={f.status} /></td>
              <td>{formatConfidence(f.confidence)}</td>
              <td>
                {failing.has(path) ? <Pill tone="bad" icon="alert">{COPY.detail.fail}</Pill> : <Pill tone="ok" icon="check">{COPY.detail.ok}</Pill>}
              </td>
            </tr>
            {path === selected && <EvidenceRow evidence={f.evidence} />}
            </Fragment>
          ))}
        </tbody>
      </table>
    </div>
  );
}
