import { BaseEdge, EdgeLabelRenderer, type Edge, type EdgeProps } from "@xyflow/react";
import { tracePath, type TraceEdgeData } from "../../lib/pipelineGraph";
import { formatDuration } from "../format";

export type TraceFlowEdge = Edge<TraceEdgeData, "trace">;

export function TraceEdge({ id, sourceX, sourceY, targetX, targetY, data }: EdgeProps<TraceFlowEdge>) {
  const state = data?.state ?? "queued";
  const duration = data?.durationMs ?? null;
  const labelX = (sourceX + targetX) / 2;
  const labelY = (sourceY + targetY) / 2;
  return (
    <>
      <BaseEdge id={id} path={tracePath(sourceX, sourceY, targetX, targetY)} className={`trace ${state}`} interactionWidth={0} />
      <rect className={`trace-dot ${state}`} x={sourceX - 4} y={sourceY - 4} width="8" height="8" transform={`rotate(45 ${sourceX} ${sourceY})`} />
      {duration !== null && (
        <EdgeLabelRenderer>
          <span className={`edgelab ${state}`} style={{ transform: `translate(-50%, -50%) translate(${labelX}px, ${labelY}px)` }}>
            {formatDuration(duration)}
          </span>
        </EdgeLabelRenderer>
      )}
    </>
  );
}
