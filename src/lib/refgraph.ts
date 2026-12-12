import { CONFIG } from "../config";

export type OverrideScope = "one_lp" | "all_lps";

export type RefEdge =
  | { type: "defines" | "uses" | "subject-to"; from: string; to: string }
  | { type: "overrides"; from: string; to: string; scope: OverrideScope; precedence: number };

export type RefLimits = { maxNodes: number; maxEdges: number };

export type Section = { id: string; title: string; start: number; end: number; text: string };

export type RefGraph = {
  sections: Section[];
  refs: Map<string, Set<string>>;
  definitions: Map<string, string>;
  edges: RefEdge[];
  truncated: boolean;
};

export type SectionContext = { section: Section; referenced: Section[] };

const HEADING = /^[ \t]*(?:(?:Section|SECTION|Article|ARTICLE)[ \t]+)?(\d+(?:\.\d+)*)\.?[ \t]+(\S[^\n]{0,120})$/gm;
const REF_LIST =
  /\b(?:Sections?|Articles?)\s+(\d+(?:\.\d+)*(?:\([a-z0-9]+\))*(?:\s*(?:,|and|or|through)\s*\d+(?:\.\d+)*(?:\([a-z0-9]+\))*)*)/g;
const SUBJECT_TO =
  /\b(?:subject\s+to|notwithstanding)\s+(?:Sections?|Articles?)\s+(\d+(?:\.\d+)*(?:\([a-z0-9]+\))*(?:\s*(?:,|and|or|through)\s*\d+(?:\.\d+)*(?:\([a-z0-9]+\))*)*)/gi;
const DEFINITION =
  /["“]([A-Z][\w\s-]{0,60}?)["”]\s+(?:shall\s+)?(?:means|has the meaning|have the meaning)|\((?:the\s+|each,?\s+an?\s+)?["“]([A-Z][\w\s-]{0,60}?)["”]\)/g;

export function splitSections(text: string): Section[] {
  const marks = [...text.matchAll(HEADING)].map((m) => ({
    id: m[1] ?? "",
    title: (m[2] ?? "").trim(),
    start: m.index,
  }));
  return marks.map((m, i) => {
    const end = marks[i + 1]?.start ?? text.length;
    return { ...m, end, text: text.slice(m.start, end) };
  });
}

function referencedIds(text: string): string[] {
  const ids: string[] = [];
  for (const m of text.matchAll(REF_LIST)) {
    for (const n of (m[1] ?? "").matchAll(/\d+(?:\.\d+)*/g)) ids.push(n[0]);
  }
  return ids;
}

function idsIn(text: string, pattern: RegExp): Set<string> {
  const ids = new Set<string>();
  for (const m of text.matchAll(pattern)) {
    for (const n of (m[1] ?? "").matchAll(/\d+(?:\.\d+)*/g)) ids.add(n[0]);
  }
  return ids;
}

function overrideOf(section: Section): { scope: OverrideScope; precedence: number } | undefined {
  if (/side\s+letter/i.test(section.title)) return { scope: "one_lp", precedence: 2 };
  if (/amendment/i.test(section.title)) return { scope: "all_lps", precedence: 1 };
  return undefined;
}

function findDefinitions(sections: Section[]): Map<string, string> {
  const definitions = new Map<string, string>();
  for (const s of sections) {
    for (const m of s.text.matchAll(DEFINITION)) {
      const term = (m[1] ?? m[2] ?? "").trim();
      if (!definitions.has(term)) definitions.set(term, s.id);
    }
  }
  return definitions;
}

function usesTerm(text: string, term: string): boolean {
  return new RegExp(`\\b${term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`).test(text);
}

function edgesOfSection(s: Section, known: Set<string>, definitions: Map<string, string>): RefEdge[] {
  const edges: RefEdge[] = [];
  for (const [term, defId] of definitions) if (defId === s.id) edges.push({ type: "defines", from: s.id, to: term });
  const override = overrideOf(s);
  const subjectTo = idsIn(s.text, SUBJECT_TO);
  const targets = new Set<string>();
  for (const id of referencedIds(s.text)) if (known.has(id) && id !== s.id) targets.add(id);
  for (const to of targets) {
    if (override) edges.push({ type: "overrides", from: s.id, to, ...override });
    else edges.push({ type: subjectTo.has(to) ? "subject-to" : "uses", from: s.id, to });
  }
  for (const [term, defId] of definitions) {
    if (defId !== s.id && !targets.has(defId) && usesTerm(s.text, term)) {
      targets.add(defId);
      edges.push({ type: "uses", from: s.id, to: defId });
    }
  }
  return edges;
}

export function buildRefGraph(
  text: string,
  limits: RefLimits = { maxNodes: CONFIG.limits.maxRefNodes, maxEdges: CONFIG.limits.maxRefEdges },
): RefGraph {
  const all = splitSections(text);
  const sections = all.slice(0, limits.maxNodes);
  const known = new Set(sections.map((s) => s.id));
  const definitions = findDefinitions(sections);
  const allEdges = sections.flatMap((s) => edgesOfSection(s, known, definitions));
  const edges = allEdges.slice(0, limits.maxEdges);
  const refs = new Map<string, Set<string>>(sections.map((s) => [s.id, new Set<string>()]));
  for (const e of edges) if (e.type !== "defines") refs.get(e.from)?.add(e.to);
  return { sections, refs, definitions, edges, truncated: all.length > sections.length || allEdges.length > edges.length };
}

export function sectionForQuote(graph: RefGraph, quote: string): Section | undefined {
  const q = quote.replace(/\s+/g, " ").trim();
  return graph.sections.find((s) => s.text.replace(/\s+/g, " ").includes(q));
}

export function overridersOf(graph: RefGraph, sectionId: string): Section[] {
  const byId = new Map(graph.sections.map((s) => [s.id, s]));
  const ranked: { section: Section; precedence: number }[] = [];
  for (const e of graph.edges) {
    const section = byId.get(e.from);
    if (e.type === "overrides" && e.to === sectionId && section) ranked.push({ section, precedence: e.precedence });
  }
  return ranked.sort((a, b) => b.precedence - a.precedence || a.section.start - b.section.start).map((r) => r.section);
}

export function contextForSection(
  graph: RefGraph,
  sectionId: string,
  opts: { depth?: number; maxSections?: number } = {},
): SectionContext | undefined {
  const { depth = 1, maxSections = 8 } = opts;
  const byId = new Map(graph.sections.map((s) => [s.id, s]));
  const section = byId.get(sectionId);
  if (!section) return undefined;
  const seen = new Set([sectionId]);
  let frontier = [sectionId];
  const referenced: Section[] = overridersOf(graph, sectionId).slice(0, maxSections);
  for (const o of referenced) seen.add(o.id);
  for (let d = 0; d < depth && referenced.length < maxSections; d++) {
    const next: string[] = [];
    for (const id of frontier) {
      for (const r of graph.refs.get(id) ?? []) {
        if (seen.has(r) || referenced.length >= maxSections) continue;
        seen.add(r);
        next.push(r);
        const found = byId.get(r);
        if (found) referenced.push(found);
      }
    }
    frontier = next;
  }
  return { section, referenced };
}

export function contextForQuote(
  graph: RefGraph,
  quote: string,
  opts?: { depth?: number; maxSections?: number },
): SectionContext | undefined {
  const s = sectionForQuote(graph, quote);
  return s ? contextForSection(graph, s.id, opts) : undefined;
}
