import type { TrendPoint } from "../../lib/evalOverview";
import { formatEvalCost } from "../../lib/evalReport";
import { formatPercent } from "../../lib/percent";
import { COPY } from "../copy";
import { formatTime } from "../format";
import { Panel } from "../kit/Panel";
import { barWidth } from "./barWidth";

const T = COPY.evals.trend;
const NONE = COPY.evals.tiles.none;

export function TrendPanel({ trend }: { trend: TrendPoint[] }) {
  return (
    <Panel title={T.title} tabWidth={150}>
      {trend.length < 2 && <p className="muted">{T.single}</p>}
      <div className="table-wrap" tabIndex={0} role="region" aria-label={T.title}>
        <table>
          <caption className="visually-hidden">{T.caption}</caption>
          <thead>
            <tr>
              <th scope="col">{T.run}</th>
              <th scope="col">{T.precision}</th>
              <th scope="col">{T.recall}</th>
              <th scope="col">{T.cost}</th>
            </tr>
          </thead>
          <tbody>
            {trend.map((p) => (
              <tr key={p.runId}>
                <th scope="row">
                  {formatTime(p.startedAt)} <code>{p.gitSha.slice(0, 7)}</code>
                </th>
                <td>
                  <span className="bar-cell">
                    <span className="bar" aria-hidden="true"><i style={{ width: barWidth(p.precision) }} /></span>
                    {formatPercent(p.precision, NONE)}
                  </span>
                </td>
                <td>{formatPercent(p.recall, NONE)}</td>
                <td>{formatEvalCost(p.costUsd, p.costUnknownCases, COPY.runs.unknown)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Panel>
  );
}
