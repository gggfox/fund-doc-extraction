import { addUsage, ZERO_USAGE, type LlmClient, type LlmUsage } from "../llm";
import { reviewStatus } from "../review";
import type { DocType, Page } from "../types";
import { buildEvidence } from "./evidence";
import { classifyStage, evaluateStage, extractStage, verifyStage, type CorrectedCase } from "./logic";
import type { StageOps, StoreIn } from "./types";

export type MemoryState = {
  usage: LlmUsage;
  runs: StoreIn[];
  calls: string[];
};

export function memoryOps(
  pages: Page[],
  llm: LlmClient,
  cases: CorrectedCase[] = [],
): StageOps & { state: MemoryState } {
  const state: MemoryState = { usage: ZERO_USAGE, runs: [], calls: [] };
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
      return { pageCount: pages.length };
    },
    async classify() {
      mark("classify");
      const r = await classifyStage(pages, llm, state.usage);
      if (r.ok) state.usage = addUsage(state.usage, r.usage);
      return r;
    },
    async evidence(_id, docType: DocType) {
      mark("evidence");
      const e = await buildEvidence(pages, docType);
      return { text: e.text, strategy: e.strategy, issues: e.issues, guards: e.guards, tokens: e.tokens, budgetTokens: e.budgetTokens, sectionsIncluded: e.sectionsIncluded, sectionsTotal: e.sectionsTotal };
    },
    async extract(_id, docType, context) {
      mark("extract");
      const r = await extractStage(context, docType as Exclude<DocType, "other">, llm, state.usage);
      if (r.ok) state.usage = addUsage(state.usage, r.usage);
      return r;
    },
    async verify(_id, docType, doc) {
      mark("verify");
      return verifyStage(docType as Exclude<DocType, "other">, doc, pages);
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
      return evaluateStage(last?.fields as never, cases);
    },
  };
}
