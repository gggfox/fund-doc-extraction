import { statusKey } from "../lib/scanFault";
import { COPY } from "./copy";
import { StatusPill } from "./kit/Pill";

const LABELS: Record<string, string> = COPY.status;

export function Badge({ value, errorCode }: { value: string; errorCode?: string | undefined }) {
  const key = statusKey(value, errorCode);
  return <StatusPill status={key === value ? value : key} label={LABELS[key] ?? value} />;
}
