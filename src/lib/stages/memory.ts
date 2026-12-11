import { addUsage, ZERO_USAGE, type LlmClient, type LlmUsage } from "../llm";
import { DEFAULT_MODEL_SETTINGS, type ModelSettings } from "../modelConfig";
import { reviewStatus } from "../review";
import { pagesIn, planSplit, type PageRange } from "../packet";
import type { Issue, Page, PageFooter } from "../types";
import { buildEvidence } from "./evidence";
import { classifyStage, evaluateStage, extractStage, verifyWithCrossCheck, type CorrectedCase } from "./logic";
import type { StageOps, StoreIn } from "./types";

export type MemoryState = {
  usage: LlmUsage;
  runs: StoreIn[];
  calls: string[];
  children: { id: string; range: PageRange; pages: Page[] }[];
};

export function memoryOps(
  pages: Page[],
  llm: LlmClient,
  cases: CorrectedCase[] = [],
  { parseIssues = [], settings = DEFAULT_MODEL_SETTINGS, footers }: { parseIssues?: Issue[]; settings?: ModelSettings; footers?: PageFooter[] } = {},
): StageOps & { state: MemoryState } {
  const state: MemoryState = { usage: ZERO_USAGE, runs: [], calls: [], children: [] };
  const mark = (name: string) => state.calls.push(name);
  return {
    state,
    async ingest() {
      mark("ingest");
    },
    async scan() {
      mark("scan");
      return { ok: true as const };
    },
    async parse() {
      mark("parse");
      return { pageCount: pages.length, issues: parseIssues, split: planSplit(pages), ...(footers ? { footers } : {}) };
    },
    async split(id, ranges) {
      mark("split");
      for (const range of ranges) {
        if (state.children.some((c) => c.range.start === range.start && c.range.end === range.end)) continue;
        state.children.push({ id: `${id}#pages-${range.start}-${range.end}`, range, pages: pagesIn(pages, range) });
      }
      return { children: state.children.map((c) => c.id) };
    },
    async classify() {
      mark("classify");
      const r = await classifyStage(pages, llm, { used: state.usage, settings });
      if (r.ok) state.usage = addUsage(state.usage, r.usage);
      return r;
    },
    async evidence(_id, docType) {
      mark("evidence");
      const e = await buildEvidence(pages, docType);
      return { text: e.text, strategy: e.strategy, issues: e.issues, guards: e.guards, tokens: e.tokens, budgetTokens: e.budgetTokens, sectionsIncluded: e.sectionsIncluded, sectionsTotal: e.sectionsTotal };
    },
    async extract(_id, docType, context, variant) {
      mark("extract");
      const r = await extractStage(context, docType, llm, { used: state.usage, settings, ...(variant ? { variant } : {}) });
      if (r.ok) state.usage = addUsage(state.usage, r.usage);
      return r;
    },
    async verify(_id, input) {
      mark("verify");
      const r = await verifyWithCrossCheck(input, pages, llm, { used: state.usage, settings });
      if (r.usage) state.usage = addUsage(state.usage, r.usage);
      return r;
    },
    async review(_id, issues) {
      mark("review");
      return { status: reviewStatus(issues) };
    },
    async store(_id, input) {
      mark("store");
      state.runs.push(input);
      return { runId: `run-${state.runs.length}` };
    },
    async evaluate() {
      mark("evaluate");
      const last = state.runs[state.runs.length - 1];
      return evaluateStage(last?.fields ?? null, cases);
    },
  };
}
