import { useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { api } from "../../convex/_generated/api";
import { formatPercent } from "../lib/percent";
import { COPY } from "./copy";
import { Panel } from "./kit/Panel";
import { TableBox } from "./kit/TableBox";
import { Tile } from "./kit/Tile";

export type Approval = FunctionReturnType<typeof api.metrics.approval>;

const pct = (n: number | null) => formatPercent(n, COPY.approval.none);

function RateTable({ caption, label, rows }: { caption: string; label: string; rows: { key: string; total: number; complete: number; rate: number | null }[] }) {
  return (
    <TableBox label={caption}>
      <table>
        <caption className="visually-hidden">{caption}</caption>
        <thead>
          <tr>
            <th scope="col">{label}</th>
            <th scope="col">{COPY.approval.runs}</th>
            <th scope="col">{COPY.approval.complete}</th>
            <th scope="col">{COPY.approval.rate}</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.key}>
              <th scope="row">{r.key}</th>
              <td>{r.total}</td>
              <td>{r.complete}</td>
              <td>{pct(r.rate)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </TableBox>
  );
}

function CodeTable({ rows }: { rows: Approval["byCode"] }) {
  return (
    <TableBox label={COPY.approval.codeCaption}>
      <table>
        <caption className="visually-hidden">{COPY.approval.codeCaption}</caption>
        <thead>
          <tr>
            <th scope="col">{COPY.approval.code}</th>
            <th scope="col">{COPY.approval.runs}</th>
            <th scope="col">{COPY.approval.share}</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.code}>
              <th scope="row"><code>{r.code}</code></th>
              <td>{r.runs}</td>
              <td>{pct(r.rate)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </TableBox>
  );
}

export function ApprovalView({ stats }: { stats: Approval }) {
  const disagree = stats.byCode.find((c) => c.code === "model_disagreement");
  return (
    <Panel title={COPY.approval.panel}>
      <p className="muted hint">{COPY.approval.lede}</p>
      <div className="tiles four">
        <Tile hero label={COPY.approval.tileRate} value={pct(stats.overall.rate)}>
          <span className="sub">{COPY.approval.tileScope}</span>
        </Tile>
        <Tile label={COPY.approval.runs} value={stats.overall.total} />
        <Tile label={COPY.approval.complete} value={stats.overall.complete} />
        <Tile label={COPY.approval.tileDisagree} value={pct(disagree?.rate ?? 0)} />
      </div>
      <RateTable caption={COPY.approval.typeCaption} label={COPY.approval.type} rows={stats.byType.map((r) => ({ ...r, key: r.docType }))} />
      <RateTable caption={COPY.approval.dayCaption} label={COPY.approval.day} rows={stats.byDay.map((r) => ({ ...r, key: r.day }))} />
      <CodeTable rows={stats.byCode} />
      {stats.truncated && <p className="muted hint">{COPY.approval.limit}</p>}
    </Panel>
  );
}

export function ApprovalPanel() {
  const stats = useQuery(api.metrics.approval);
  if (stats === undefined) return <p role="status">{COPY.runs.loading}</p>;
  if (stats.overall.total === 0) return null;
  return <ApprovalView stats={stats} />;
}
