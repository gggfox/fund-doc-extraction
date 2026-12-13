import { Link } from "@tanstack/react-router";
import { useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { useState } from "react";
import { CONFIG } from "../config";
import { formatEvalCost, sumCost } from "../lib/evalReport";
import { api } from "../../convex/_generated/api";
import { ApprovalPanel } from "./ApprovalPanel";
import { Badge } from "./Badge";
import { COPY } from "./copy";
import { formatTime, formatUsd } from "./format";
import { Panel } from "./kit/Panel";
import { ShortName } from "./kit/ShortName";
import { TableBox } from "./kit/TableBox";
import { Tile } from "./kit/Tile";
import { RunFilter, type RunFilterValue } from "./RunFilter";

type Run = FunctionReturnType<typeof api.views.runs>[number];

export function formatCost(costUsd: number | null): string {
  return costUsd === null ? COPY.runs.unknown : formatUsd(costUsd);
}

export function runsCostText(runs: { usage: { costUsd: number | null } }[]): string {
  const { costUsd, costUnknownCases } = sumCost(runs.map((r) => r.usage.costUsd));
  return formatEvalCost(costUsd, costUnknownCases, COPY.runs.unknown, (n) => formatUsd(n));
}

function RunsTable({ runs }: { runs: Run[] }) {
  return (
    <TableBox label={COPY.runs.tableHelp}>
      <table className="runs-table">
        <caption className="visually-hidden">{COPY.runs.panel}</caption>
        <thead>
          <tr>
            <th scope="col">{COPY.runs.document}</th>
            <th scope="col">{COPY.runs.created}</th>
            <th scope="col">{COPY.runs.status}</th>
            <th scope="col">{COPY.runs.type}</th>
            <th scope="col">{COPY.runs.prompt}</th>
            <th scope="col">{COPY.runs.schema}</th>
            <th scope="col">{COPY.runs.models}</th>
            <th scope="col" className="num">{COPY.runs.issues}</th>
            <th scope="col" className="num">{COPY.runs.cost}</th>
          </tr>
        </thead>
        <tbody>
          {runs.map((r) => (
            <tr key={r._id}>
              <th scope="row">
                <Link to="/documents/$id" params={{ id: r.jobId }} title={r.filename}><ShortName name={r.filename} /></Link>
              </th>
              <td>{formatTime(r._creationTime)}</td>
              <td><Badge value={r.status} /></td>
              <td>{r.docType}</td>
              <td><code>{r.promptVersion}</code></td>
              <td><code>{r.schemaVersion}</code></td>
              <td className="models"><code>{r.models.classify}</code><code>{r.models.extract}</code></td>
              <td className="num">{r.issueCount}</td>
              <td className="num" title={r.usage.costNote}>{formatCost(r.usage.costUsd)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </TableBox>
  );
}

function Tiles({ runs }: { runs: Run[] }) {
  return (
    <div className="tiles four">
      <Tile hero label={COPY.runs.tiles.shown} value={runs.length}>
        <span className="sub">{COPY.runs.tileScope}</span>
      </Tile>
      <Tile label={COPY.runs.tiles.review} value={runs.filter((r) => r.status === "needs_review").length} />
      <Tile label={COPY.runs.tiles.issues} value={runs.reduce((n, r) => n + r.issueCount, 0)} />
      <Tile label={COPY.runs.tiles.cost} value={runsCostText(runs)} />
    </div>
  );
}

function RunsBody({ runs }: { runs: Run[] | undefined }) {
  const [filter, setFilter] = useState<RunFilterValue>("all");
  if (runs === undefined) return <p role="status">{COPY.runs.loading}</p>;
  if (runs.length === 0) return <p>{COPY.runs.empty}</p>;
  const shown = filter === "all" ? runs : runs.filter((r) => r.status === filter);
  return (
    <>
      <Tiles runs={runs} />
      <Panel title={COPY.runs.panel}>
        <RunFilter value={filter} onChange={setFilter} />
        {shown.length === 0 ? <p>{COPY.runs.emptyFiltered}</p> : <RunsTable runs={shown} />}
        {runs.length >= CONFIG.limits.listRuns && <p className="muted hint">{COPY.runs.limit}</p>}
      </Panel>
    </>
  );
}

export function RunsPage() {
  const runs = useQuery(api.views.runs);
  return (
    <>
      <h1>{COPY.headings.runs}</h1>
      <p className="lede">{COPY.runs.lede}</p>
      <ApprovalPanel />
      <RunsBody runs={runs} />
    </>
  );
}
