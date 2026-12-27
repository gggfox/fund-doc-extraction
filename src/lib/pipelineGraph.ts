import { STAGES, type Stage } from "./stages/types";
import type { Badge, StepView } from "./stepProgress";

export { STAGES };
export type { Stage };

export const NODE_WIDTH = 188;
export const NODE_HEIGHT = 112;
export const GAP_X = 72;
export const GAP_Y = 64;

export type NodeStatus = "pending" | "running" | "done" | "failed" | "waiting" | "held" | "quarantined";
export type TraceState = "done" | "run" | "queued" | "review" | "failed";
export type HandleId = "s-r" | "s-l" | "s-b" | "t-l" | "t-r" | "t-t";

export type StepNodeData = {
  step: Stage;
  index: number;
  human: boolean;
  status: NodeStatus;
  attempts: number;
  retries: number;
  startedAt: number | null;
  finishedAt: number | null;
  durationMs: number | null;
  costUsd: number | null;
  model: string | null;
  error: string | null;
  badges: Badge[];
  humanCount: number;
};

export type GraphNode = {
  id: Stage;
  type: "step";
  position: { x: number; y: number };
  data: StepNodeData;
  draggable: false;
  connectable: false;
};

export type TraceEdgeData = { state: TraceState; durationMs: number | null };

export type GraphEdge = {
  id: string;
  source: Stage;
  target: Stage;
  sourceHandle: HandleId;
  targetHandle: HandleId;
  type: "trace";
  data: TraceEdgeData;
  focusable: false;
};

export type PipelineInput = {
  steps: StepView[];
  jobStatus: string;
  humanCount: number;
  columns: number;
};

export type PipelineGraph = { nodes: GraphNode[]; edges: GraphEdge[]; width: number; height: number };

const HUMAN_STEPS: ReadonlySet<Stage> = new Set<Stage>(["review"]);

export function nodeStatus(step: StepView, jobStatus: string): NodeStatus {
  if (step.step === "scan" && jobStatus === "quarantined") return "quarantined";
  if (step.step === "scan" && jobStatus === "scan_hold") return "held";
  if (step.step === "review" && jobStatus === "needs_review") return "waiting";
  switch (step.state) {
    case "pending":
      return "pending";
    case "running":
      return "running";
    case "succeeded":
      return "done";
    case "failed":
      return "failed";
  }
}

export function traceState(source: NodeStatus, target: NodeStatus, humanCount: number): TraceState {
  if (source === "failed" || source === "quarantined") return "failed";
  if (target === "running") return "run";
  if (target === "waiting" && humanCount > 0) return "review";
  if (source === "done" && target === "done") return "done";
  return "queued";
}

export function gridPosition(index: number, columns: number): { x: number; y: number } {
  const cols = Math.max(1, Math.floor(columns));
  const row = Math.floor(index / cols);
  const raw = index % cols;
  const col = row % 2 === 0 ? raw : cols - 1 - raw;
  return { x: col * (NODE_WIDTH + GAP_X), y: row * (NODE_HEIGHT + GAP_Y) };
}

export function handlesFor(index: number, columns: number): { sourceHandle: HandleId; targetHandle: HandleId } {
  const cols = Math.max(1, Math.floor(columns));
  if ((index + 1) % cols === 0) return { sourceHandle: "s-b", targetHandle: "t-t" };
  const row = Math.floor(index / cols);
  return row % 2 === 0 ? { sourceHandle: "s-r", targetHandle: "t-l" } : { sourceHandle: "s-l", targetHandle: "t-r" };
}

export function tracePath(sx: number, sy: number, tx: number, ty: number): string {
  const dx = tx - sx;
  const dy = ty - sy;
  if (Math.abs(dx) < 1) return `M${sx} ${sy}V${ty}`;
  if (Math.abs(dy) < 1) return `M${sx} ${sy}H${tx}`;
  const dir = dx > 0 ? 1 : -1;
  const turn = dy > 0 ? 1 : -1;
  const jog = Math.min(Math.abs(dy) / 2, Math.abs(dx) / 2);
  const mid = (sx + tx) / 2;
  return `M${sx} ${sy}H${mid - dir * jog}L${mid + dir * jog} ${sy + turn * jog * 2}V${ty}H${tx}`;
}

type ViewData = Pick<StepNodeData, "attempts" | "retries" | "startedAt" | "finishedAt" | "durationMs" | "costUsd" | "model" | "error" | "badges">;

const NO_VIEW_DATA: ViewData = {
  attempts: 0,
  retries: 0,
  startedAt: null,
  finishedAt: null,
  durationMs: null,
  costUsd: null,
  model: null,
  error: null,
  badges: [],
};

function viewData(view: StepView | undefined): ViewData {
  if (!view) return NO_VIEW_DATA;
  const { attempts, startedAt, finishedAt, durationMs, costUsd, model, error, badges } = view;
  return { attempts, retries: Math.max(0, attempts - 1), startedAt, finishedAt, durationMs, costUsd, model, error, badges };
}

function toNode(stage: Stage, index: number, view: StepView | undefined, input: PipelineInput & { status: NodeStatus }): GraphNode {
  const human = HUMAN_STEPS.has(stage);
  return {
    id: stage,
    type: "step",
    position: gridPosition(index, input.columns),
    draggable: false,
    connectable: false,
    data: { step: stage, index, human, status: input.status, humanCount: human ? input.humanCount : 0, ...viewData(view) },
  };
}

export function buildPipelineGraph(input: PipelineInput): PipelineGraph {
  const { steps, jobStatus, humanCount, columns } = input;
  const byStep = new Map(steps.map((s) => [s.step, s]));
  const statuses = new Map<Stage, NodeStatus>();
  const nodes: GraphNode[] = STAGES.map((stage, index) => {
    const view = byStep.get(stage);
    const status = view ? nodeStatus(view, jobStatus) : "pending";
    statuses.set(stage, status);
    return toNode(stage, index, view, { ...input, status });
  });
  const edges: GraphEdge[] = STAGES.slice(0, -1).map((source, index) => {
    const target = STAGES[index + 1] ?? source;
    return {
      id: `${source}-${target}`,
      source,
      target,
      ...handlesFor(index, columns),
      type: "trace",
      focusable: false,
      data: {
        state: traceState(statuses.get(source) ?? "pending", statuses.get(target) ?? "pending", humanCount),
        durationMs: byStep.get(source)?.durationMs ?? null,
      },
    };
  });
  const cols = Math.max(1, Math.floor(columns));
  const rows = Math.ceil(STAGES.length / cols);
  const usedCols = Math.min(cols, STAGES.length);
  return {
    nodes,
    edges,
    width: usedCols * NODE_WIDTH + (usedCols - 1) * GAP_X,
    height: rows * NODE_HEIGHT + (rows - 1) * GAP_Y,
  };
}

export function humanCountFor(status: string, issues: unknown): number {
  if (status !== "needs_review" || !Array.isArray(issues)) return 0;
  return issues.length;
}

export type GraphSummary = {
  retries: number;
  guardsPassed: number;
  guardsFailed: number;
  dedupeHits: number;
  humanCount: number;
  doneSteps: number;
  totalSteps: number;
};

export function summarizeGraph(nodes: GraphNode[], dedupeHits: number, humanCount: number): GraphSummary {
  let retries = 0;
  let guardsPassed = 0;
  let guardsFailed = 0;
  let doneSteps = 0;
  for (const n of nodes) {
    retries += n.data.retries;
    if (n.data.status === "done") doneSteps += 1;
    for (const b of n.data.badges) {
      if (b.ok) guardsPassed += 1;
      else guardsFailed += 1;
    }
  }
  return { retries, guardsPassed, guardsFailed, dedupeHits, humanCount, doneSteps, totalSteps: nodes.length };
}

export function columnsForWidth(width: number): number {
  if (width >= 1000) return 5;
  if (width >= 620) return 3;
  return 2;
}
