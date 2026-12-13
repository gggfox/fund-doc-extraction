import { useQuery } from "convex/react";
import { api } from "../../convex/_generated/api";
import { CONFIG } from "../config";
import { cachedShare, type CostRollup, type RollupRow } from "../lib/costRollup";
import { costText as costTextWith, rollupView, type CostLabels } from "../lib/costView";
import { formatPercent } from "../lib/percent";
import { COPY } from "./copy";
import { formatDuration, formatNumber, formatUsd } from "./format";
import { Panel } from "./kit/Panel";
import { TableBox } from "./kit/TableBox";
import { Tile } from "./kit/Tile";

const C = COPY.cost;

const costLabels = (): CostLabels => ({ unknown: C.unknown, usd: (n) => formatUsd(n), partial: C.partial });
const costText = (r: RollupRow) => costTextWith(r, costLabels());

const tokens = (r: RollupRow) => formatNumber(r.promptTokens + r.completionTokens);
const share = (r: RollupRow) => formatPercent(cachedShare(r), C.none);
const latency = (r: RollupRow) => (r.avgLatencyMs === null ? C.none : formatDuration(r.avgLatencyMs));

function CostTable({ spec, rows }: { spec: { title: string; key: string }; rows: RollupRow[] }) {
  return (
    <Panel title={spec.title}>
      <TableBox label={`${spec.title}. ${C.help}`}>
        <table>
          <caption className="visually-hidden">{spec.title}</caption>
          <thead>
            <tr>
              <th scope="col">{spec.key}</th>
              <th scope="col">{C.runs}</th>
              <th scope="col">{C.cost}</th>
              <th scope="col">{C.tokens}</th>
              <th scope="col">{C.cached}</th>
              <th scope="col">{C.latency}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.key}>
                <th scope="row">{r.key}</th>
                <td>{r.runs}</td>
                <td>{costText(r)}</td>
                <td>{tokens(r)}</td>
                <td>{share(r)}</td>
                <td>{latency(r)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableBox>
    </Panel>
  );
}

export function CostView({ rollup }: { rollup: CostRollup }) {
  const view = rollupView(rollup);
  if (view.kind === "empty") return <p>{C.empty(CONFIG.limits.costRollupDays)}</p>;
  const { total } = view;
  return (
    <div className="stack">
      <div className="tiles four">
        <Tile hero label={C.tiles.cost} value={costText(total)}>
          <span className="sub">{C.tileScope(view.days, total.runs)}</span>
        </Tile>
        <Tile label={C.tiles.cached} value={share(total)} />
        <Tile label={C.tiles.latency} value={latency(total)} />
        <Tile label={C.tiles.unknown} value={total.costUnknownRuns} />
      </div>
      <CostTable spec={C.byDay} rows={rollup.byDay} />
      <CostTable spec={C.byDocType} rows={rollup.byDocType} />
      <CostTable spec={C.byModel} rows={rollup.byModel} />
      {view.limited && <p className="muted hint">{C.limit(CONFIG.limits.costRollupRuns)}</p>}
    </div>
  );
}

export function CostPage() {
  const rollup = useQuery(api.costs.rollup, {});
  return (
    <>
      <h1>{COPY.headings.costs}</h1>
      <p className="lede">{C.lede}</p>
      {rollup === undefined ? <p role="status">{C.loading}</p> : <CostView rollup={rollup} />}
    </>
  );
}
