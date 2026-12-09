import type { FieldView } from "../../lib/evalOverview";
import { formatPercent } from "../../lib/percent";
import { COPY } from "../copy";
import { Pill } from "../kit/Pill";
import { Panel } from "../kit/Panel";

const F = COPY.evals.fields;
const NONE = COPY.evals.tiles.none;

export function FieldsPanel({ fields }: { fields: FieldView[] }) {
  return (
    <Panel title={F.title} tabWidth={200}>
      <div className="table-wrap" tabIndex={0} role="region" aria-label={F.title}>
        <table>
          <caption className="visually-hidden">{F.caption}</caption>
          <thead>
            <tr>
              <th scope="col">{F.path}</th>
              <th scope="col">{F.precision}</th>
              <th scope="col">{F.wrong}</th>
              <th scope="col">{F.recall}</th>
              <th scope="col">{F.labels}</th>
              <th scope="col">{F.predicted}</th>
              <th scope="col">{F.correct}</th>
            </tr>
          </thead>
          <tbody>
            {fields.map((f) => (
              <tr key={f.path}>
                <th scope="row"><code>{f.path}</code></th>
                <td>{formatPercent(f.precision, NONE)}</td>
                <td>{f.wrong > 0 ? <Pill tone="bad" icon="alert">{`${f.wrong} ${F.wrongUnit}`}</Pill> : F.noWrong}</td>
                <td>{formatPercent(f.recall, NONE)}</td>
                <td>{f.labels}</td>
                <td>{f.predicted}</td>
                <td>{f.correct}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Panel>
  );
}
