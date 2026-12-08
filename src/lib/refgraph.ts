export type Section = { id: string; title: string; start: number; end: number; text: string };

export type RefGraph = {
  sections: Section[];
  refs: Map<string, Set<string>>;
  definitions: Map<string, string>;
};

export type SectionContext = { section: Section; referenced: Section[] };

const HEADING = /^[ \t]*(?:(?:Section|SECTION|Article|ARTICLE)[ \t]+)?(\d+(?:\.\d+)*)\.?[ \t]+(\S[^\n]{0,120})$/gm;
const REF_LIST =
  /\b(?:Sections?|Articles?)\s+(\d+(?:\.\d+)*(?:\([a-z0-9]+\))*(?:\s*(?:,|and|or|through)\s*\d+(?:\.\d+)*(?:\([a-z0-9]+\))*)*)/g;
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

export function buildRefGraph(text: string): RefGraph {
  const sections = splitSections(text);
  const known = new Set(sections.map((s) => s.id));
  const definitions = new Map<string, string>();
  for (const s of sections) {
    for (const m of s.text.matchAll(DEFINITION)) {
      const term = (m[1] ?? m[2] ?? "").trim();
      if (!definitions.has(term)) definitions.set(term, s.id);
    }
  }
  const refs = new Map<string, Set<string>>();
  for (const s of sections) {
    const out = new Set<string>();
    for (const id of referencedIds(s.text)) if (known.has(id) && id !== s.id) out.add(id);
    for (const [term, defId] of definitions) {
      if (defId !== s.id && new RegExp(`\\b${term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`).test(s.text)) {
        out.add(defId);
      }
    }
    refs.set(s.id, out);
  }
  return { sections, refs, definitions };
}

export function sectionForQuote(graph: RefGraph, quote: string): Section | undefined {
  const q = quote.replace(/\s+/g, " ").trim();
  return graph.sections.find((s) => s.text.replace(/\s+/g, " ").includes(q));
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
  const referenced: Section[] = [];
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
