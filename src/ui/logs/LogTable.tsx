import { Link } from "@tanstack/react-router";
import { COPY } from "../copy";
import { formatNumber, formatTime } from "../format";
import { ShortName } from "../kit/ShortName";
import { TableBox } from "../kit/TableBox";
import { durationText, stateLabel, type LogRow } from "./StepFacts";

type OpenRow = (row: LogRow) => void;

function Row({ row, onOpen }: { row: LogRow; onOpen: OpenRow }) {
  const L = COPY.logs;
  const time = formatTime(row.startedAt);
  return (
    <tr className={row.state === "failed" ? "log-row bad" : "log-row"} onClick={() => onOpen(row)}>
      <th scope="row">
        <button type="button" className="log-open" aria-haspopup="dialog" aria-label={`${L.open}: ${COPY.steps[row.step]}, ${row.filename ?? L.none}, ${time}`}>
          {time}
        </button>
      </th>
      <td>
        {row.filename === null ? (
          L.none
        ) : (
          <Link to="/documents/$id" params={{ id: row.jobId }} title={row.filename} onClick={(e) => e.stopPropagation()}>
            <ShortName name={row.filename} />
          </Link>
        )}
      </td>
      <td>{COPY.steps[row.step]}</td>
      <td>{stateLabel(row.state)}</td>
      <td className="num">{formatNumber(row.attempts)}</td>
      <td className="num">{durationText(row.durationMs)}</td>
      <td>{row.model ?? L.none}</td>
      <td>{row.errorCode ?? L.none}</td>
    </tr>
  );
}

export function LogTable({ rows, onOpen }: { rows: LogRow[]; onOpen: OpenRow }) {
  const L = COPY.logs;
  return (
    <TableBox label={L.tableHelp}>
      <table className="log-table">
        <caption className="visually-hidden">{L.panel}</caption>
        <thead>
          <tr>
            <th scope="col">{L.time}</th>
            <th scope="col">{L.document}</th>
            <th scope="col">{L.step}</th>
            <th scope="col">{L.state}</th>
            <th scope="col" className="num">{L.attempts}</th>
            <th scope="col" className="num">{L.duration}</th>
            <th scope="col">{L.model}</th>
            <th scope="col">{L.errorCode}</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <Row key={r.id} row={r} onOpen={onOpen} />
          ))}
        </tbody>
      </table>
    </TableBox>
  );
}
