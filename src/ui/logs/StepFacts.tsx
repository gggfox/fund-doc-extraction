import type { FunctionReturnType } from "convex/server";
import type { api } from "../../../convex/_generated/api";
import { COPY } from "../copy";
import { formatDuration, formatNumber, formatTime, formatUsd } from "../format";

export type LogRow = FunctionReturnType<typeof api.stepLogs.recent>["rows"][number];
export type StepFactsRow = Omit<LogRow, "filename">;

export const stateLabel = (state: StepFactsRow["state"]): string =>
  ({ running: COPY.nodeStatus.running, succeeded: COPY.nodeStatus.done, failed: COPY.nodeStatus.failed })[state];

export const durationText = (ms: number | null): string => (ms === null ? COPY.logs.none : formatDuration(ms));

function costText(usage: StepFactsRow["usage"]): string {
  if (usage === null) return COPY.logs.none;
  return usage.costUsd === null ? COPY.logs.unknownCost : formatUsd(usage.costUsd);
}

function Facts({ row }: { row: StepFactsRow }) {
  const L = COPY.logs;
  const facts: [string, string][] = [
    [L.state, stateLabel(row.state)],
    [L.attempts, formatNumber(row.attempts)],
    [L.errorCode, row.errorCode ?? L.none],
    [L.model, row.model ?? L.none],
    [L.started, formatTime(row.startedAt)],
    [L.duration, durationText(row.durationMs)],
    [L.cost, costText(row.usage)],
    [L.tokens, row.usage === null ? L.none : formatNumber(row.usage.tokens)],
  ];
  return (
    <dl className="facts">
      {facts.map(([name, value]) => (
        <div key={name} className={name === L.errorCode && row.errorCode !== null ? "bad" : undefined}>
          <dt>{name}</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  );
}

export function StepFacts({ row }: { row: StepFactsRow }) {
  return (
    <>
      {row.error !== null && <p className="log-error">{row.error}</p>}
      <Facts row={row} />
      {row.guards.length > 0 && (
        <ul className="log-guards" aria-label={COPY.logs.guards}>
          {row.guards.map((g, i) => (
            <li key={`${g.name}-${i}`} className={g.passed ? "chip ok" : "chip bad"}>
              {g.passed ? COPY.logs.passed(g.name) : COPY.logs.failed(g.name)}
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
