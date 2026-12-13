import { useAction, useQuery } from "convex/react";
import { useState } from "react";
import { api } from "../../convex/_generated/api";
import { MODEL_STEPS, type ModelStep } from "../lib/modelConfig";
import { draftFromRows, formatPrice, reviewDraft, type DraftReview, type ModelDraft } from "../lib/modelForm";
import { COPY } from "./copy";
import { formatNumber, formatTime } from "./format";
import { Panel } from "./kit/Panel";

const S = COPY.settings;

export type StepModelRow = { step: ModelStep; model: string; contextTokens: number | null; isDefault: boolean };

export type LogRow = { id: string; step: ModelStep; oldModel: string; newModel: string; changedByName: string; changedAt: number };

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
                <td>{r.contextTokens === null ? S.unknown : `${formatNumber(r.contextTokens)} ${S.tokens}`}</td>
                <td>{r.isDefault ? S.isDefault : S.saved}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Panel>
  );
}

export function ChangeLog({ rows }: { rows: LogRow[] }) {
  return (
    <Panel title={S.logTitle}>
      {rows.length === 0 ? (
        <p>{S.logEmpty}</p>
      ) : (
        <div className="table-wrap" tabIndex={0} role="region" aria-label={S.logTitle}>
          <table>
            <caption className="visually-hidden">{S.logCaption}</caption>
            <thead>
              <tr>
                <th scope="col">{S.logWhen}</th>
                <th scope="col">{S.logWho}</th>
                <th scope="col">{S.step}</th>
                <th scope="col">{S.from}</th>
                <th scope="col">{S.to}</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id}>
                  <td>{formatTime(r.changedAt)}</td>
                  <td>{r.changedByName}</td>
                  <td>{S.steps[r.step]}</td>
                  <td>
                    <code>{r.oldModel}</code>
                  </td>
                  <td>
                    <code>{r.newModel}</code>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Panel>
  );
}

export function ReviewTable({ review }: { review: DraftReview }) {
  return (
    <div className="table-wrap" tabIndex={0} role="region" aria-label={S.confirmTitle}>
      <table>
        <caption className="visually-hidden">{S.confirmTitle}</caption>
        <thead>
          <tr>
            <th scope="col">{S.step}</th>
            <th scope="col">{S.from}</th>
            <th scope="col">{S.to}</th>
            <th scope="col">{S.price}</th>
          </tr>
        </thead>
        <tbody>
          {review.changes.map((c) => (
            <tr key={c.step}>
              <th scope="row">{S.steps[c.step]}</th>
              <td>
                <code>{c.from}</code>
              </td>
              <td>
                <code>{c.to}</code>
              </td>
              <td>{formatPrice(c.price, S.priceUnknown)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function ModelInputs({ draft, review, onChange }: { draft: ModelDraft; review: DraftReview; onChange: (step: ModelStep, text: string) => void }) {
  return MODEL_STEPS.map((step) => {
    const error = review.errors[step];
    return (
      <div key={step} className="stack">
        <label htmlFor={`model-${step}`}>
          {S.modelFor} {S.steps[step].toLowerCase()}
        </label>
        <input
          id={`model-${step}`}
          value={draft[step]}
          spellCheck={false}
          autoComplete="off"
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? `model-${step}-error` : undefined}
          onChange={(e) => onChange(step, e.target.value)}
        />
        {error && (
          <p id={`model-${step}-error`} className="issues">
            {error}
          </p>
        )}
      </div>
    );
  });
}

export function EditForm({ rows, onSave }: { rows: StepModelRow[]; onSave: (step: ModelStep, model: string) => Promise<unknown> }) {
  const current = draftFromRows(rows);
  const [draft, setDraft] = useState<ModelDraft>(current);
  const [confirming, setConfirming] = useState(false);
  const [state, setState] = useState<"idle" | "saving" | "failed" | "saved">("idle");
  const [problem, setProblem] = useState("");
  const review = reviewDraft(current, draft);
  const hasErrors = Object.keys(review.errors).length > 0;

  async function save() {
    setState("saving");
    try {
      for (const c of review.changes) await onSave(c.step, c.to);
      setState("saved");
      setConfirming(false);
    } catch (e) {
      setProblem(e instanceof Error ? e.message : S.saveFailed);
      setState("failed");
    }
  }

  return (
    <Panel title={S.editTitle}>
      <p>{S.editLede}</p>
      {confirming ? (
        <div className="stack">
          <h3>{S.confirmTitle}</h3>
          <ReviewTable review={review} />
          <div className="row">
            <button type="button" disabled={state === "saving"} onClick={() => void save()}>
              {state === "saving" ? S.saving : S.confirm}
            </button>
            <button type="button" className="secondary" disabled={state === "saving"} onClick={() => setConfirming(false)}>
              {S.back}
            </button>
          </div>
        </div>
      ) : (
        <form
          className="stack"
          onSubmit={(e) => {
            e.preventDefault();
            setState("idle");
            setConfirming(true);
          }}
        >
          <ModelInputs draft={draft} review={review} onChange={(step, text) => setDraft({ ...draft, [step]: text })} />
          <div className="row">
            <button type="submit" disabled={review.changes.length === 0 || hasErrors}>
              {S.review}
            </button>
            {review.changes.length === 0 && !hasErrors && <span>{S.noChange}</span>}
          </div>
        </form>
      )}
      {state === "saved" && <p role="status">{S.savedOk}</p>}
      {state === "failed" && (
        <p role="alert" className="issues">
          {S.saveFailed} {problem}
        </p>
      )}
    </Panel>
  );
}

function Content() {
  const rows = useQuery(api.modelConfig.current);
  const log = useQuery(api.modelConfig.history);
  const me = useQuery(api.users.me);
  const change = useAction(api.modelConfig.change);
  if (rows === undefined || me === undefined) return <p role="status">{S.loading}</p>;
  return (
    <>
      <ModelsTable rows={rows} />
      {me.role === "admin" ? <EditForm rows={rows} onSave={(step, model) => change({ step, model })} /> : <p>{S.readOnly}</p>}
      <ChangeLog rows={log ?? []} />
    </>
  );
}

export function SettingsPage() {
  return (
    <>
      <h1>{COPY.headings.settings}</h1>
      <p className="lede">{S.lede}</p>
      <div className="stack">
        <Content />
      </div>
    </>
  );
}
