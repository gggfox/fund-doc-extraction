import { STAGES, type Stage } from "../../lib/pipelineGraph";
import { COPY } from "../copy";

export const RANGES = ["hour", "day", "week", "all"] as const;
export type Range = (typeof RANGES)[number];

const HOUR = 3_600_000;
const SPAN: Record<Range, number | null> = { hour: HOUR, day: 24 * HOUR, week: 168 * HOUR, all: null };

export function sinceFor(range: Range, now: number): number {
  const span = SPAN[range];
  return span === null ? 0 : now - span;
}

export type Filters = { errorsOnly: boolean; step: Stage | undefined; range: Range; since: number };

export function LogFilters({ value, onChange }: { value: Filters; onChange: (v: Filters) => void }) {
  const L = COPY.logs;
  return (
    <div className="row log-filters">
      <div className="seg">
        <button type="button" aria-pressed={value.errorsOnly} onClick={() => onChange({ ...value, errorsOnly: !value.errorsOnly })}>
          {L.errorsOnly}
        </button>
      </div>
      <label>
        {L.stepFilter}
        <select value={value.step ?? ""} onChange={(e) => onChange({ ...value, step: STAGES.find((s) => s === e.target.value) })}>
          <option value="">{L.anyStep}</option>
          {STAGES.map((s) => (
            <option key={s} value={s}>
              {COPY.steps[s]}
            </option>
          ))}
        </select>
      </label>
      <label>
        {L.timeFilter}
        <select
          value={value.range}
          onChange={(e) => {
            const range = RANGES.find((r) => r === e.target.value) ?? "all";
            onChange({ ...value, range, since: sinceFor(range, Date.now()) });
          }}
        >
          {RANGES.map((r) => (
            <option key={r} value={r}>
              {L.ranges[r]}
            </option>
          ))}
        </select>
      </label>
    </div>
  );
}
