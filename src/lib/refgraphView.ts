import type { RefEdgeRow, RefNodeRow } from "./refgraphRows";

export const REF_NODE_WIDTH = 168;
export const REF_NODE_HEIGHT = 56;
const GAP_X = 48;
const GAP_Y = 40;
const MAX_COLUMNS = 6;

export const EDGE_TYPES = ["defines", "uses", "subject-to", "overrides"] as const;
export type EdgeType = (typeof EDGE_TYPES)[number];

export type RefFlowNode = {
  id: string;
  position: { x: number; y: number };
  data: { label: string };
};

export type RefFlowEdge = {
  id: string;
  source: string;
  target: string;
  data: { type: EdgeType; label: string };
};

export function columnsFor(count: number): number {
  return Math.max(1, Math.min(MAX_COLUMNS, Math.ceil(Math.sqrt(count))));
}

export function edgeLabel(e: RefEdgeRow): string {
  if (e.type !== "overrides") return e.type;
  const scope = e.scope === "one_lp" ? "one LP" : "all LPs";
  return e.precedence === undefined ? `overrides, ${scope}` : `overrides, ${scope}, precedence ${e.precedence}`;
}

export function buildRefFlow(nodes: RefNodeRow[], edges: RefEdgeRow[]): { nodes: RefFlowNode[]; edges: RefFlowEdge[] } {
  const columns = columnsFor(nodes.length);
  const known = new Set(nodes.map((n) => n.sectionId));
  const flowNodes = nodes.map((n, i) => ({
    id: n.sectionId,
    position: {
      x: (i % columns) * (REF_NODE_WIDTH + GAP_X),
      y: Math.floor(i / columns) * (REF_NODE_HEIGHT + GAP_Y),
    },
    data: { label: `${n.sectionId}. ${n.title}` },
  }));
  const flowEdges = edges
    .filter((e) => known.has(e.from) && known.has(e.to))
    .map((e, i) => ({
      id: `${i}:${e.type}:${e.from}:${e.to}`,
      source: e.from,
      target: e.to,
      data: { type: e.type, label: edgeLabel(e) },
    }));
  return { nodes: flowNodes, edges: flowEdges };
}

export function sectionText(pages: { text: string }[], node: Pick<RefNodeRow, "start" | "end">): string {
  return pages
    .map((p) => p.text)
    .join("\n\n")
    .slice(node.start, node.end)
    .trim();
}

export function edgesOf(sectionId: string, edges: RefEdgeRow[]): RefEdgeRow[] {
  return edges.filter((e) => e.from === sectionId || e.to === sectionId);
}
