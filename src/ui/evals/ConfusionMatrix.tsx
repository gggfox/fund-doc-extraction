import { cellKind } from "../../lib/evalConfusion";
import { ALL_VARIANTS } from "../../lib/lpaVariant";
import { formatPercent } from "../../lib/percent";
import { DOC_TYPES } from "../../lib/types";
import { COPY } from "../copy";
import { Icon } from "../kit/Icons";
import { Panel } from "../kit/Panel";

const C = COPY.evals.confusion;
const kindWord = () => ({ correct: C.correct, wrong: C.wrong, none: C.none }) as const;

type MatrixCell<L extends string> = { expected: L; predicted: L; count: number };
type MatrixData<L extends string> = { cells: MatrixCell<L>[]; accuracy: number | null } | null;
type MatrixCopy<L extends string> = { title: string; caption: string; corner: string; accuracy: string; absent: string; types: Record<L, string> };

function Cell({ cell }: { cell: MatrixCell<string> }) {
  const kind = cellKind(cell);
  return (
    <td className={`cm-cell ${kind}`}>
      <span className="cm-n">{cell.count}</span>
      <span className="cm-w">
        {kind === "correct" && <Icon name="check" />}
        {kind === "wrong" && <Icon name="alert" />}
        {kindWord()[kind]}
      </span>
    </td>
  );
}

function Matrix<L extends string>({ labels, copy, confusion }: { labels: readonly L[]; copy: MatrixCopy<L>; confusion: MatrixData<L> }) {
  const count = (e: L, p: L) => confusion?.cells.find((c) => c.expected === e && c.predicted === p)?.count ?? 0;
  return (
    <Panel title={copy.title} tabWidth={300}>
      {confusion === null ? (
        <p>{copy.absent}</p>
      ) : (
        <>
          <p className="muted">
            {copy.accuracy}: <strong>{formatPercent(confusion.accuracy, COPY.evals.tiles.none)}</strong>
          </p>
          <div className="table-wrap" tabIndex={0} role="region" aria-label={copy.title}>
            <table className="cm">
              <caption className="visually-hidden">{copy.caption}</caption>
              <thead>
                <tr>
                  <th scope="col">
                    <span className="visually-hidden">{copy.corner}</span>
                    <span aria-hidden="true">{C.expected} / {C.predicted}</span>
                  </th>
                  {labels.map((p) => (
                    <th key={p} scope="col">{`${C.predicted}: ${copy.types[p]}`}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {labels.map((e) => (
                  <tr key={e}>
                    <th scope="row">{`${C.expected}: ${copy.types[e]}`}</th>
                    {labels.map((p) => (
                      <Cell key={p} cell={{ expected: e, predicted: p, count: count(e, p) }} />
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

export function ConfusionMatrix({ confusion }: { confusion: MatrixData<(typeof DOC_TYPES)[number]> }) {
  return <Matrix labels={DOC_TYPES} copy={C} confusion={confusion} />;
}

export function VariantMatrix({ variants }: { variants: MatrixData<(typeof ALL_VARIANTS)[number]> }) {
  return <Matrix labels={ALL_VARIANTS} copy={COPY.evals.variants} confusion={variants} />;
}
