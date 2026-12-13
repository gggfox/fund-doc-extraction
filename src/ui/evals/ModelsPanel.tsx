import { modelSetCount, type ModelCompareRow } from "../../lib/evalModels";
import { formatEvalCost } from "../../lib/evalReport";
import { formatPercent } from "../../lib/percent";
import { COPY } from "../copy";
import { formatDuration, formatTime } from "../format";
import { Panel } from "../kit/Panel";

const M = COPY.evals.models;
const R = COPY.evals.run;

function Models({ row }: { row: ModelCompareRow }) {
  if (!row.models) return <span className="muted">{M.notRecorded}</span>;
  return (
    <span className="models">
      <code>{row.models.classify}</code>
      <code>{row.models.extract}</code>
    </span>
  );
}

export function ModelsPanel({ rows }: { rows: ModelCompareRow[] }) {
  return (
    <Panel title={M.title} tabWidth={150}>
      {modelSetCount(rows) < 2 && <p className="muted">{M.single}</p>}
      <div className="table-wrap" tabIndex={0} role="region" aria-label={M.title}>
        <table>
          <caption className="visually-hidden">{M.caption}</caption>
          <thead>
            <tr>
              <th scope="col">{M.models}</th>
              <th scope="col">{M.kind}</th>
              <th scope="col">{M.runs}</th>
              <th scope="col">{M.precision}</th>
              <th scope="col">{M.recall}</th>
              <th scope="col">{M.classify}</th>
              <th scope="col">{M.cost}</th>
              <th scope="col">{M.latency}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.key}>
                <th scope="row">
                  <Models row={r} />
                </th>
                <td>
                  {R.layer[r.layer]}, {R.mode[r.mode].toLowerCase()} <span className="muted">{formatTime(r.startedAt)}</span>
                </td>
                <td>{r.runs}</td>
                <td>{formatPercent(r.precision, COPY.evals.tiles.none)}</td>
                <td>{formatPercent(r.recall, COPY.evals.tiles.none)}</td>
                <td>{formatPercent(r.classifyAccuracy, COPY.evals.tiles.none)}</td>
                <td>{formatEvalCost(r.costUsd, r.costUnknownCases, COPY.runs.unknown)}</td>
                <td>{formatDuration(r.avgLatencyMs)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Panel>
  );
}
