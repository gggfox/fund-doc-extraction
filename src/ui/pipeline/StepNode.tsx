import { Handle, Position, type Node, type NodeProps } from "@xyflow/react";
import type { NodeStatus, StepNodeData } from "../../lib/pipelineGraph";
import { useContext } from "react";
import { COPY } from "../copy";
import { formatClock, formatDuration } from "../format";
import { Icon, type IconName } from "../kit/Icons";
import { Orb } from "../kit/Orb";
import { shapeClass } from "../kit/Shape";
import { StepOpen } from "./stepOpen";

export type StepFlowNode = Node<StepNodeData, "step">;

const STATUS_ICON: Record<NodeStatus, IconName> = {
  pending: "dot",
  running: "run",
  done: "check",
  failed: "alert",
  waiting: "person",
  held: "lock",
  quarantined: "lock",
};

const MAX_BADGES = 3;

export function nodeLabel(d: StepNodeData): string {
  const parts = [`${d.index + 1}. ${COPY.steps[d.step]}`, COPY.nodeStatus[d.status]];
  if (d.retries > 0) parts.push(`${COPY.pipeline.node.retry} x${d.retries}`);
  if (d.humanCount > 0) parts.push(`${d.humanCount} ${COPY.pipeline.node.flagged}`);
  if (d.startedAt !== null) parts.push(`${COPY.pipeline.tip.started} ${formatClock(d.startedAt)}`);
  if (d.finishedAt !== null) parts.push(`${COPY.pipeline.tip.finished} ${formatClock(d.finishedAt)}`);
  if (d.durationMs !== null) parts.push(`${COPY.pipeline.tip.duration} ${formatDuration(d.durationMs)}`);
  if (d.error !== null) parts.push(`${COPY.pipeline.tip.error} ${d.error}`);
  for (const b of d.badges) parts.push(b.label);
  return parts.join(", ");
}

function Marker({ data }: { data: StepNodeData }) {
  if (data.status === "done") {
    return (
      <span className="chk" aria-hidden="true">
        <Icon name="check" />
      </span>
    );
  }
  if (data.human) {
    return (
      <span className="hum" aria-hidden="true">
        <Icon name="person" />
      </span>
    );
  }
  return null;
}

function Tip({ data }: { data: StepNodeData }) {
  const T = COPY.pipeline.tip;
  const none = T.none;
  const rows: [string, string][] = [
    [T.status, COPY.nodeStatus[data.status]],
    [T.started, data.startedAt === null ? none : formatClock(data.startedAt)],
    [T.finished, data.finishedAt === null ? none : formatClock(data.finishedAt)],
    [T.duration, data.durationMs === null ? none : formatDuration(data.durationMs)],
  ];
  if (data.error !== null) rows.push([T.error, data.error]);
  return (
    <dl className={`${shapeClass("cut4")} tip`} aria-hidden="true">
      {rows.map(([k, v]) => (
        <div key={k} className={k === T.error ? "bad" : undefined}>
          <dt>{k}</dt>
          <dd title={v}>{v}</dd>
        </div>
      ))}
    </dl>
  );
}

export function StepNode({ data }: NodeProps<StepFlowNode>) {
  const extra = data.badges.slice(MAX_BADGES);
  const open = useContext(StepOpen);
  return (
    <>
    <div className={`${shapeClass("cut4")} node ${data.status}${data.human ? " human" : ""}`}>
      <Handle type="target" position={Position.Left} id="t-l" isConnectable={false} />
      <Handle type="target" position={Position.Right} id="t-r" isConnectable={false} />
      <Handle type="target" position={Position.Top} id="t-t" isConnectable={false} />
      <Handle type="source" position={Position.Right} id="s-r" isConnectable={false} />
      <Handle type="source" position={Position.Left} id="s-l" isConnectable={false} />
      <Handle type="source" position={Position.Bottom} id="s-b" isConnectable={false} />
      <div className="top">
        <span>{String(data.index + 1).padStart(2, "0")}</span>
        <span>{data.human ? COPY.pipeline.node.human : COPY.pipeline.node.auto}</span>
      </div>
      <h3>
        <Marker data={data} />
        {COPY.steps[data.step]}
      </h3>
      <div className="st">
        <Icon name={STATUS_ICON[data.status]} />
        {COPY.nodeStatus[data.status]}
        {data.durationMs !== null && <span className="dur">{formatDuration(data.durationMs)}</span>}
      </div>
      <ul className="chips" aria-hidden="true">
        {data.retries > 0 && <li className="chip warn">{`${COPY.pipeline.node.retry} x${data.retries}`}</li>}
        {data.humanCount > 0 && <li className="chip review">{`${data.humanCount} ${COPY.pipeline.node.flagged}`}</li>}
        {data.badges.slice(0, MAX_BADGES).map((b) => (
          <li key={b.label} className={b.ok ? "chip ok" : "chip bad"}>
            {b.label}
          </li>
        ))}
        {extra.length > 0 && <li className="chip">{`+${extra.length}`}</li>}
      </ul>
      {data.status === "running" && <Orb size={34} label={COPY.pipeline.orb} />}
    </div>
    <Tip data={data} />
    {open && (
      <button type="button" className="node-open nopan" aria-haspopup="dialog" aria-label={`${COPY.logs.open}: ${nodeLabel(data)}`} onClick={() => open(data.step)} />
    )}
    </>
  );
}
