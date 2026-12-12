import { CONFIG } from "../../config";
import { DOC_TYPE_DEFS } from "../doctypes";
import { guard, type GuardResult } from "../guards";
import { pagesToPrompt } from "../parse";
import { buildRefGraph, contextForSection, type RefGraph, type Section } from "../refgraph";
import { DEFAULT_MODEL_SETTINGS, type ModelSettings } from "../modelConfig";
import { contextBudgetTokens, estimateTokens } from "../tokens";
import type { DocType, Issue, Page } from "../types";
import type { ContextPath } from "./types";

export type EvidenceContext = {
  strategy: ContextPath;
  text: string;
  pagesIncluded: number;
  tokens: number;
  budgetTokens: number;
  sectionsIncluded: number;
  sectionsTotal: number;
  issues: Issue[];
  guards: GuardResult[];
};

export type RetrieveInput = { docType: DocType; sections: Section[] };

export type SectionRetriever = (input: RetrieveInput) => Promise<Section[] | null>;

export const keywordRetriever: SectionRetriever = async ({ docType, sections }) => {
  if (docType === "other") return null;
  const words = DOC_TYPE_DEFS[docType].keywords.map((k) => k.toLowerCase());
  if (words.length === 0) return null;
  const scored = sections
    .map((s) => {
      const text = s.text.toLowerCase();
      return { s, score: words.filter((w) => text.includes(w)).length };
    })
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score || a.s.start - b.s.start);
  return scored.length === 0 ? null : scored.slice(0, CONFIG.limits.retrievalMaxSections).map((x) => x.s);
};

export function expandWithReferences(fullText: string, selected: Section[]): Section[] {
  const graph = buildRefGraph(fullText);
  const out = new Map(selected.map((s) => [s.id, s]));
  for (const s of selected) {
    const opts = { depth: CONFIG.limits.refDepth, maxSections: CONFIG.limits.refMaxSections };
    for (const r of contextForSection(graph, s.id, opts)?.referenced ?? []) if (!out.has(r.id)) out.set(r.id, r);
  }
  return [...out.values()];
}

export function refGraphOfPages(pages: Page[]): RefGraph {
  return buildRefGraph(layout(pages).fullText);
}

type Layout = { fullText: string; starts: number[]; pages: Page[] };

function layout(pages: Page[]): Layout {
  const starts: number[] = [];
  let offset = 0;
  const parts = pages.map((p) => {
    starts.push(offset);
    offset += p.text.length + 2;
    return p.text;
  });
  return { fullText: parts.join("\n\n"), starts, pages };
}

function renderRange(l: Layout, from: number, to: number): string {
  const pageNo = (i: number): number => l.pages[i]?.page ?? 0;
  let page = 0;
  for (let i = 0; i < l.starts.length; i++) if ((l.starts[i] ?? Infinity) <= from) page = i;
  let out = `[Page ${pageNo(page)}]\n`;
  let cursor = from;
  for (let i = page + 1; i < l.starts.length; i++) {
    const b = l.starts[i] ?? Infinity;
    if (b >= to) break;
    out += `${l.fullText.slice(cursor, b).trimEnd()}\n\n[Page ${pageNo(i)}]\n`;
    cursor = b;
  }
  return out + l.fullText.slice(cursor, to);
}

function fullResult(
  strategy: ContextPath,
  text: string,
  base: Pick<EvidenceContext, "pagesIncluded" | "budgetTokens" | "sectionsIncluded" | "sectionsTotal">,
  issues: Issue[],
): EvidenceContext {
  const tokens = estimateTokens(text);
  const detail = `${strategy}: ${tokens} of ${base.budgetTokens} tokens`;
  return {
    strategy,
    text,
    tokens,
    ...base,
    issues,
    guards: [guard("context_fit", strategy !== "truncated", detail)],
  };
}

function truncatedFallback(pages: Page[], whole: string, budget: number, total: number): EvidenceContext {
  const text = whole.slice(0, Math.floor(budget * CONFIG.limits.charsPerToken));
  const included = pages.filter((p) => text.includes(`[Page ${p.page}]`)).length;
  const issues: Issue[] = [
    {
      path: "evidence",
      code: "evidence_truncated",
      message: `Document has about ${estimateTokens(whole)} tokens. Only ${budget} tokens went to the model.`,
    },
  ];
  return fullResult("truncated", text, { pagesIncluded: included, budgetTokens: budget, sectionsIncluded: 0, sectionsTotal: total }, issues);
}

function pickWithinBudget(l: Layout, ordered: Section[], front: string, budget: number): { text: string; used: number; cut: boolean } {
  const chosen: { s: Section; text: string }[] = [];
  let tokens = estimateTokens(front);
  let cut = false;
  for (const s of ordered) {
    let text = renderRange(l, s.start, s.end);
    let cost = estimateTokens(text);
    if (tokens + cost > budget && chosen.length === 0) {
      text = text.slice(0, Math.max(0, Math.floor((budget - tokens) * CONFIG.limits.charsPerToken)));
      cost = estimateTokens(text);
      cut = true;
    }
    if (tokens + cost > budget) continue;
    chosen.push({ s, text });
    tokens += cost;
  }
  chosen.sort((a, b) => a.s.start - b.s.start);
  const body = chosen.map((c) => c.text).join("\n\n");
  return { text: front ? `${front}\n\n${body}` : body, used: chosen.length, cut };
}

export async function buildEvidence(
  pages: Page[],
  docType: DocType,
  retrieve: SectionRetriever = keywordRetriever,
  settings: ModelSettings = DEFAULT_MODEL_SETTINGS,
): Promise<EvidenceContext> {
  const budget = contextBudgetTokens(settings.models.extract, settings.contextTokens);
  const whole = pagesToPrompt(pages, Number.MAX_SAFE_INTEGER);
  if (estimateTokens(whole) <= budget) {
    return fullResult("whole_document", whole, { pagesIncluded: pages.length, budgetTokens: budget, sectionsIncluded: 0, sectionsTotal: 0 }, []);
  }
  const l = layout(pages);
  const sections = buildRefGraph(l.fullText).sections;
  const picked = sections.length > 0 ? await retrieve({ docType, sections }) : null;
  if (!picked) return truncatedFallback(pages, whole, budget, sections.length);

  const referenced = expandWithReferences(l.fullText, picked).filter((s) => !picked.some((p) => p.id === s.id));
  const frontEnd = Math.min(sections[0]?.start ?? 0, CONFIG.limits.retrievalFrontChars);
  const front = frontEnd > 0 ? renderRange(l, 0, frontEnd) : "";
  const r = pickWithinBudget(l, [...picked, ...referenced], front, budget);
  const issues: Issue[] = r.cut
    ? [{ path: "evidence", code: "evidence_truncated", message: "A section was cut to fit the model budget." }]
    : [];
  const pagesIncluded = pages.filter((p) => r.text.includes(`[Page ${p.page}]`)).length;
  const result = fullResult(
    "section_retrieval",
    r.text,
    { pagesIncluded, budgetTokens: budget, sectionsIncluded: r.used, sectionsTotal: sections.length },
    issues,
  );
  return r.cut ? { ...result, guards: [guard("context_fit", false, "section cut to fit budget")] } : result;
}
