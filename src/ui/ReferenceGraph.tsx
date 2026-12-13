import { Background, Controls, MarkerType, ReactFlow, type Edge, type Node } from "@xyflow/react";
import { useQuery } from "convex/react";
import { useMemo, useState } from "react";
import type { RefEdgeRow, RefNodeRow } from "../lib/refgraphRows";
import { buildRefFlow, edgeLabel, edgesOf, EDGE_TYPES, REF_NODE_HEIGHT, REF_NODE_WIDTH, sectionText } from "../lib/refgraphView";
import { api } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";
import { COPY } from "./copy";
import { Panel } from "./kit/Panel";

type Pages = { page: number; text: string }[] | undefined;

const aria = () => ({ "controls.ariaLabel": COPY.references.controls });
const CANVAS_HEIGHT = 420;

export function ReferenceGraph({ jobId, pages }: { jobId: Id<"jobs">; pages: Pages }) {
  const graph = useQuery(api.views.referenceGraph, { jobId });
  if (!graph || graph.nodes.length === 0) return null;
  return <ReferencePanel nodes={graph.nodes} edges={graph.edges} pages={pages} />;
}

export function ReferencePanel({ nodes, edges, pages }: { nodes: RefNodeRow[]; edges: RefEdgeRow[]; pages: Pages }) {
  const [selected, setSelected] = useState<string | null>(null);
  const flow = useMemo(() => buildRefFlow(nodes, edges), [nodes, edges]);
  const flowNodes: Node[] = useMemo(
    () =>
      flow.nodes.map((n) => ({
        ...n,
        className: `refnode${n.id === selected ? " on" : ""}`,
        style: { width: REF_NODE_WIDTH, height: REF_NODE_HEIGHT },
        draggable: false,
        connectable: false,
      })),
    [flow.nodes, selected],
  );
  const flowEdges: Edge[] = useMemo(
    () =>
      flow.edges.map((e) => ({
        id: e.id,
        source: e.source,
        target: e.target,
        className: `refedge ${e.data.type}`,
        markerEnd: { type: MarkerType.ArrowClosed },
        ariaLabel: e.data.label,
        focusable: false,
      })),
    [flow.edges],
  );
  const node = nodes.find((n) => n.sectionId === selected) ?? null;
  return (
    <Panel title={COPY.references.title}>
      <ul className="reflegend" aria-label={COPY.references.legend}>
        {EDGE_TYPES.map((t) => (
          <li key={t} className={`refkey ${t}`}>{COPY.references.types[t]}</li>
        ))}
      </ul>
      <div className="refcanvas" role="region" aria-label={COPY.references.region} style={{ height: CANVAS_HEIGHT }}>
        <ReactFlow
          nodes={flowNodes}
          edges={flowEdges}
          nodesDraggable={false}
          nodesConnectable={false}
          edgesFocusable={false}
          zoomOnScroll={false}
          preventScrolling={false}
          minZoom={0.2}
          maxZoom={1.5}
          fitView
          ariaLabelConfig={aria()}
          onNodeClick={(_, n) => setSelected(n.id)}
        >
          <Background gap={22} size={1.3} />
          <Controls showInteractive={false} />
        </ReactFlow>
      </div>
      <RefList nodes={nodes} edges={edges} selected={selected} onSelect={setSelected} />
      {node ? <SectionDetail node={node} edges={edgesOf(node.sectionId, edges)} pages={pages} /> : <p className="muted">{COPY.references.help}</p>}
    </Panel>
  );
}

function RefList({ nodes, edges, selected, onSelect }: { nodes: RefNodeRow[]; edges: RefEdgeRow[]; selected: string | null; onSelect: (id: string) => void }) {
  return (
    <ul className="visually-hidden" aria-label={COPY.references.list}>
      {nodes.map((n) => (
        <li key={n.sectionId}>
          <button type="button" aria-pressed={n.sectionId === selected} onClick={() => onSelect(n.sectionId)}>
            {n.sectionId}. {n.title}
          </button>
          {edgesOf(n.sectionId, edges).filter((e) => e.from === n.sectionId).map((e, i) => (
            <span key={i}> {edgeLabel(e)} {e.to}.</span>
          ))}
        </li>
      ))}
    </ul>
  );
}

function SectionDetail({ node, edges, pages }: { node: RefNodeRow; edges: RefEdgeRow[]; pages: Pages }) {
  const text = pages ? sectionText(pages, node) : null;
  return (
    <div aria-live="polite">
      <h3>{COPY.references.selected} {node.sectionId}. {node.title}</h3>
      {edges.length > 0 && (
        <>
          <p className="muted">{COPY.references.edgesOf}</p>
          <ul>
            {edges.map((e, i) => (
              <li key={i}>{e.from} {edgeLabel(e)} {e.to}</li>
            ))}
          </ul>
        </>
      )}
      {text === null && <p className="muted">{COPY.references.loadingText}</p>}
      {text !== null && text === "" && <p className="muted">{COPY.references.noText}</p>}
      {text && <blockquote className="reftext">{text}</blockquote>}
    </div>
  );
}
