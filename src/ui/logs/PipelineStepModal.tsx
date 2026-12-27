import { useQuery } from "convex/react";
import { api } from "../../../convex/_generated/api";
import type { Id } from "../../../convex/_generated/dataModel";
import type { Stage } from "../../lib/pipelineGraph";
import { COPY } from "../copy";
import { LogModal } from "./LogModal";
import { StepFacts } from "./StepFacts";

type Props = { jobId: Id<"jobs">; filename: string; step: Stage; onClose: () => void };

function Body({ jobId, step }: { jobId: Id<"jobs">; step: Stage }) {
  const found = useQuery(api.stepLogs.forStep, { jobId, step });
  if (found === undefined) return <p role="status">{COPY.logs.loading}</p>;
  if (!found?.row) return <p>{COPY.logs.notRun}</p>;
  return <StepFacts row={found.row} />;
}

export function PipelineStepModal({ jobId, filename, step, onClose }: Props) {
  return (
    <LogModal title={COPY.logs.title(COPY.steps[step])} filename={filename} onClose={onClose}>
      <Body jobId={jobId} step={step} />
    </LogModal>
  );
}
