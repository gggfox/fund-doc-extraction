import { CONFIG } from "../config";
import type { RefEdge, RefGraph } from "./refgraph";

export type RefNodeRow = { sectionId: string; title: string; start: number; end: number };

export type RefEdgeRow = {
  type: RefEdge["type"];
  from: string;
  to: string;
  scope?: "one_lp" | "all_lps";
  precedence?: number;
};

export type RefGraphRows = { nodes: RefNodeRow[]; edges: RefEdgeRow[]; truncated: boolean };

function edgeRow(e: RefEdge): RefEdgeRow {
  if (e.type === "overrides") return { type: e.type, from: e.from, to: e.to, scope: e.scope, precedence: e.precedence };
  return { type: e.type, from: e.from, to: e.to };
}

export function graphRows(graph: RefGraph): RefGraphRows {
  const nodes = graph.sections.slice(0, CONFIG.limits.maxRefNodes);
  const edges = graph.edges.slice(0, CONFIG.limits.maxRefEdges);
  return {
    nodes: nodes.map((s) => ({ sectionId: s.id, title: s.title, start: s.start, end: s.end })),
    edges: edges.map(edgeRow),
    truncated: graph.truncated || nodes.length < graph.sections.length || edges.length < graph.edges.length,
  };
}
