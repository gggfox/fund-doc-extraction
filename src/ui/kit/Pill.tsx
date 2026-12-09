import { statusTone, type Tone, type ToneIcon } from "../../lib/statusTone";
import { Icon, type IconName } from "./Icons";

const ICONS: Record<ToneIcon, IconName> = {
  check: "check",
  person: "person",
  alert: "alert",
  run: "run",
  lock: "lock",
  dot: "dot",
};

export function Pill({ tone, icon, children }: { tone: Tone; icon: ToneIcon; children: string }) {
  return (
    <span className={`pill ${tone}`}>
      <Icon name={ICONS[icon]} />
      {children}
    </span>
  );
}

export function StatusPill({ status, label }: { status: string; label: string }) {
  const { tone, icon } = statusTone(status);
  return (
    <Pill tone={tone} icon={icon}>
      {label}
    </Pill>
  );
}
