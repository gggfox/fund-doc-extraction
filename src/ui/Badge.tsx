import { COPY } from "./copy";
import { StatusPill } from "./kit/Pill";

const LABELS: Record<string, string> = COPY.status;

export function Badge({ value }: { value: string }) {
  return <StatusPill status={value} label={LABELS[value] ?? value} />;
}
