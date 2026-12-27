import { Background, Controls, MiniMap, ReactFlow, type Edge, type Node } from "@xyflow/react";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  buildPipelineGraph,
  columnsForWidth,
  NODE_HEIGHT,
  summarizeGraph,
  type GraphNode,
} from "../../lib/pipelineGraph";
import type { StepView } from "../../lib/stepProgress";
import { COPY } from "../copy";
import { Shape } from "../kit/Shape";
import { StepNode, nodeLabel, type StepFlowNode } from "./StepNode";
import { StepOpen, type OpenStep } from "./stepOpen";
import { TraceEdge } from "./TraceEdge";

export type PipelineView = { filename: string; status: string; dedupeHits: number; steps: StepView[]; running: string | null };

const nodeTypes = { step: StepNode };
const edgeTypes = { trace: TraceEdge };
const MAX_HEIGHT = 560;
const MAP_GUTTER = 110;

const aria = () => ({
  "node.a11yDescription.default": COPY.pipeline.nodeHelp,
  "node.a11yDescription.keyboardDisabled": COPY.pipeline.nodeHelp,
  "controls.ariaLabel": COPY.pipeline.controls,
  "minimap.ariaLabel": COPY.pipeline.minimap,
});

export function toFlowNodes(nodes: GraphNode[]): StepFlowNode[] {
  return nodes.map((n) => ({ ...n, ariaLabel: nodeLabel(n.data) }));
}

function useWidth() {
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(([entry]) => setWidth(entry?.contentRect.width ?? 0));
    ro.observe(el);
    setWidth(el.getBoundingClientRect().width);
    return () => ro.disconnect();
  }, []);
  return { ref, width };
}

function StepList({ nodes }: { nodes: GraphNode[] }) {
  return (
    <ol className="visually-hidden" aria-label={COPY.pipeline.stepList}>
      {nodes.map((n) => (
        <li key={n.id}>{nodeLabel(n.data)}</li>
      ))}
    </ol>
  );
}

type GraphProps = { view: PipelineView; humanCount: number; onOpenStep?: OpenStep | null };

export function PipelineGraph({ view, humanCount, onOpenStep = null }: GraphProps) {
  const { ref, width } = useWidth();
  const columns = columnsForWidth(width);
  const graph = useMemo(
    () => buildPipelineGraph({ steps: view.steps, jobStatus: view.status, humanCount, columns }),
    [view.steps, view.status, humanCount, columns],
  );
  const runningNode = graph.nodes.find((n) => n.id === view.running);
  const summary = summarizeGraph(graph.nodes, view.dedupeHits, humanCount);
  const showMap = width >= 620;
  const gutter = showMap ? MAP_GUTTER : 64;
  const left = showMap ? "52px" : "16px";
  const height = Math.min(MAX_HEIGHT, graph.height + gutter + NODE_HEIGHT * 0.5);
  const ready = width > 0;
  const nodes: Node[] = useMemo(() => toFlowNodes(graph.nodes), [graph.nodes]);
  const edges: Edge[] = graph.edges;
  return (
    <div>
      <dl className="gsummary">
        <SummaryItem label={COPY.pipeline.summary.steps} value={`${summary.doneSteps}/${summary.totalSteps}`} />
        <SummaryItem label={COPY.pipeline.summary.retries} value={summary.retries} />
        <SummaryItem label={COPY.pipeline.summary.guards} value={summary.guardsPassed} />
        <SummaryItem label={COPY.pipeline.summary.guardsFailed} value={summary.guardsFailed} />
        <SummaryItem label={COPY.pipeline.summary.dedupe} value={summary.dedupeHits} />
        <SummaryItem label={COPY.pipeline.summary.human} value={summary.humanCount} />
      </dl>
      <div ref={ref} className="gwrap">
        <Shape kind="cut" className="gcanvas" role="region" aria-label={COPY.pipeline.graphRegion} style={{ height }}>
        {ready && (
          <StepOpen.Provider value={onOpenStep}>
          <ReactFlow
            key={columns}
            nodes={nodes}
            edges={edges}
            nodeTypes={nodeTypes}
            edgeTypes={edgeTypes}
            nodesDraggable={false}
            nodesConnectable={false}
            elementsSelectable={false}
            edgesFocusable={false}
            nodesFocusable={onOpenStep === null}
            zoomOnScroll={false}
            preventScrolling={false}
            minZoom={0.3}
            maxZoom={1.5}
            fitView
            fitViewOptions={{ padding: { top: "16px", left, right: "16px", bottom: `${gutter}px` } }}
            ariaLabelConfig={aria()}
            attributionPosition={showMap ? "bottom-left" : "bottom-right"}
          >
            <Background gap={22} size={1.3} />
            <Controls position={showMap ? "top-left" : "bottom-left"} orientation={showMap ? "vertical" : "horizontal"} showInteractive={false} />
            {showMap && <MiniMap position="bottom-right" pannable zoomable nodeStrokeWidth={2} style={{ width: 132, height: 84 }} />}
          </ReactFlow>
          </StepOpen.Provider>
        )}
        </Shape>
      </div>
      <StepList nodes={graph.nodes} />
      <p className="visually-hidden" role="status">
        {runningNode ? `${COPY.nodeStatus.running}: ${COPY.steps[runningNode.id]}` : ""}
      </p>
    </div>
  );
}

function SummaryItem({ label, value }: { label: string; value: string | number }) {
  return (
    <div>
      <dt>{label}</dt>
      <dd>{value}</dd>
    </div>
  );
}
