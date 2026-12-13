import { COPY } from "./copy";

export type RunFilterValue = "all" | "complete" | "needs_review";

const options = (): { value: RunFilterValue; label: string }[] => [
  { value: "all", label: COPY.runs.all },
  { value: "complete", label: COPY.status.complete },
  { value: "needs_review", label: COPY.status.needs_review },
];

export function RunFilter({ value, onChange }: { value: RunFilterValue; onChange: (v: RunFilterValue) => void }) {
  return (
    <div className="seg" role="group" aria-label={COPY.runs.filter}>
      {options().map((o) => (
        <button key={o.value} type="button" aria-pressed={o.value === value} onClick={() => onChange(o.value)}>
          {o.label}
        </button>
      ))}
    </div>
  );
}
