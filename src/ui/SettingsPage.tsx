import { useQuery } from "convex/react";
import { api } from "../../convex/_generated/api";
import type { ModelStep } from "../lib/modelConfig";
import { COPY } from "./copy";
import { Panel } from "./kit/Panel";

const S = COPY.settings;

export type StepModelRow = { step: ModelStep; model: string; contextTokens: number | null; isDefault: boolean };

export function ModelsTable({ rows }: { rows: StepModelRow[] }) {
  return (
    <Panel title={S.title}>
      <div className="table-wrap" tabIndex={0} role="region" aria-label={S.title}>
        <table>
          <caption className="visually-hidden">{S.caption}</caption>
          <thead>
            <tr>
              <th scope="col">{S.step}</th>
              <th scope="col">{S.model}</th>
              <th scope="col">{S.context}</th>
              <th scope="col">{S.source}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.step}>
                <th scope="row">{S.steps[r.step]}</th>
                <td>
                  <code>{r.model}</code>
                </td>
                <td>{r.contextTokens === null ? S.unknown : `${r.contextTokens.toLocaleString("en-US")} ${S.tokens}`}</td>
                <td>{r.isDefault ? S.isDefault : S.saved}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Panel>
  );
}

function Content() {
  const rows = useQuery(api.modelConfig.current);
  if (rows === undefined) return <p role="status">{S.loading}</p>;
  return <ModelsTable rows={rows} />;
}

export function SettingsPage() {
  return (
    <>
      <h1>{COPY.headings.settings}</h1>
      <p className="lede">{S.lede}</p>
      <div className="stack">
        <Content />
        <Panel title={S.changeTitle}>
          <p>{S.change}</p>
          <pre className="command">
            <code>{S.command}</code>
          </pre>
        </Panel>
      </div>
    </>
  );
}
