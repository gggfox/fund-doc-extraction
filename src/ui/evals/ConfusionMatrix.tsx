import { cellKind, confusionCount, type ConfusionCell } from "../../lib/evalConfusion";
import { formatPercent } from "../../lib/percent";
import { DOC_TYPES } from "../../lib/types";
import { COPY } from "../copy";
import { Icon } from "../kit/Icons";
import { Panel } from "../kit/Panel";

const C = COPY.evals.confusion;
const KIND_WORD = { correct: C.correct, wrong: C.wrong, none: C.none } as const;

function Cell({ cell }: { cell: ConfusionCell }) {
  const kind = cellKind(cell);
  return (
    <td className={`cm-cell ${kind}`}>
      <span className="cm-n">{cell.count}</span>
      <span className="cm-w">
        {kind === "correct" && <Icon name="check" />}
        {kind === "wrong" && <Icon name="alert" />}
        {KIND_WORD[kind]}
      </span>
    </td>
  );
}

export function ConfusionMatrix({ confusion }: { confusion: { cells: ConfusionCell[]; accuracy: number | null } | null }) {
  return (
    <Panel title={C.title} tabWidth={300}>
      {confusion === null ? (
        <p>{C.absent}</p>
      ) : (
        <>
          <p className="muted">
            {C.accuracy}: <strong>{formatPercent(confusion.accuracy, COPY.evals.tiles.none)}</strong>
          </p>
          <div className="table-wrap" tabIndex={0} role="region" aria-label={C.title}>
            <table className="cm">
              <caption className="visually-hidden">{C.caption}</caption>
              <thead>
                <tr>
                  <th scope="col">
                    <span className="visually-hidden">{C.corner}</span>
                    <span aria-hidden="true">{C.expected} / {C.predicted}</span>
                  </th>
                  {DOC_TYPES.map((p) => (
                    <th key={p} scope="col">{`${C.predicted}: ${C.types[p]}`}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {DOC_TYPES.map((e) => (
                  <tr key={e}>
                    <th scope="row">{`${C.expected}: ${C.types[e]}`}</th>
                    {DOC_TYPES.map((p) => (
                      <Cell key={p} cell={{ expected: e, predicted: p, count: confusionCount(confusion.cells, e, p) }} />
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </Panel>
  );
}
