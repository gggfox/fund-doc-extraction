import { COPY } from "./copy";

const LABELS: Record<string, string> = COPY.status;

export function Badge({ value }: { value: string }) {
  return <span className={`badge badge-${value}`}>{LABELS[value] ?? value}</span>;
}
