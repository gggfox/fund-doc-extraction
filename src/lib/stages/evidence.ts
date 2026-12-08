import { CONFIG } from "../../config";
import { pagesToPrompt } from "../parse";
import { buildRefGraph, contextForSection, type Section } from "../refgraph";
import type { DocType, Issue, Page } from "../types";

export type EvidenceContext = {
  strategy: "whole_document" | "truncated";
  text: string;
  pagesIncluded: number;
  issues: Issue[];
};

export type RetrieveInput = { docType: DocType; sections: Section[] };

// TODO: chunk sections, run hybrid search (keyword + vector), then rerank.
// Return the top sections, or null while this stub is not implemented.
export type SectionRetriever = (input: RetrieveInput) => Promise<Section[] | null>;

export const retrieveSections: SectionRetriever = async () => null;

export function expandWithReferences(fullText: string, selected: Section[]): Section[] {
  const graph = buildRefGraph(fullText);
  const out = new Map(selected.map((s) => [s.id, s]));
  for (const s of selected) {
    for (const r of contextForSection(graph, s.id)?.referenced ?? []) out.set(r.id, r);
  }
  return [...out.values()];
}

export async function buildEvidence(
  pages: Page[],
  docType: DocType,
  retrieve: SectionRetriever = retrieveSections,
): Promise<EvidenceContext> {
  const max = CONFIG.limits.maxPromptChars;
  const whole = pagesToPrompt(pages, Number.MAX_SAFE_INTEGER);
  if (whole.length <= max) {
    return { strategy: "whole_document", text: whole, pagesIncluded: pages.length, issues: [] };
  }
  const fullText = pages.map((p) => p.text).join("\n\n");
  const picked = await retrieve({ docType, sections: buildRefGraph(fullText).sections });
  if (picked) {
    const text = expandWithReferences(fullText, picked)
      .map((s) => s.text)
      .join("\n\n")
      .slice(0, max);
    return { strategy: "truncated", text, pagesIncluded: pages.length, issues: [] };
  }
  const text = whole.slice(0, max);
  const included = pages.filter((p) => text.includes(`[Page ${p.page}]`)).length;
  return {
    strategy: "truncated",
    text,
    pagesIncluded: included,
    issues: [
      {
        path: "evidence",
        code: "evidence_truncated",
        message: `Document has ${whole.length} chars. Only ${max} chars went to the model.`,
      },
    ],
  };
}
