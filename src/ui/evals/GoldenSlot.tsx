import { COPY } from "../copy";
import { Panel } from "../kit/Panel";

export function GoldenSlot() {
  return (
    <Panel title={COPY.evals.golden.title} tabWidth={190}>
      <p className="muted">{COPY.evals.golden.slot}</p>
    </Panel>
  );
}
