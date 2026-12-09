import { COPY } from "../copy";
import { LabelList } from "../golden/LabelList";
import { Panel } from "../kit/Panel";

export function GoldenSlot() {
  return (
    <Panel title={COPY.evals.golden.title} tabWidth={190}>
      <LabelList />
    </Panel>
  );
}
