import type { Issue } from "../lib/types";
import { collectFields } from "../lib/verify";
import { formatValue } from "../lib/reviewQueue";
import { Badge } from "./Badge";
import { formatConfidence } from "./format";

export function FieldsTable({
  fields,
  issues,
  selected,
  onSelect,
}: {
  fields: unknown;
  issues: Issue[];
  selected: string | null;
  onSelect: (path: string) => void;
}) {
  const rows = collectFields(fields);
  const failing = new Set(issues.map((i) => i.path));
  if (rows.length === 0) return <p>No fields extracted.</p>;
  return (
    <div className="table-wrap">
      <table>
        <caption className="visually-hidden">Extracted fields. Select a field to see its evidence.</caption>
        <thead>
          <tr>
            <th scope="col">Field</th>
            <th scope="col">Value</th>
            <th scope="col">Status</th>
            <th scope="col">Confidence</th>
            <th scope="col">Checks</th>
          </tr>
        </thead>
        <tbody>
          {rows.map(([path, f]) => (
            <tr key={path} className={path === selected ? "selected" : undefined}>
              <th scope="row">
                <button type="button" className="link-button" aria-pressed={path === selected} onClick={() => onSelect(path)}>
                  {path}
                </button>
              </th>
              <td>{formatValue(f.value) || "-"}</td>
              <td><Badge value={f.status} /></td>
              <td>{formatConfidence(f.confidence)}</td>
              <td>{failing.has(path) ? <span className="badge badge-failed">Fail</span> : <span className="badge badge-complete">Ok</span>}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
