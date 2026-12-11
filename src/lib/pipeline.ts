import type { LlmClient } from "./llm";
import { memoryOps } from "./stages/memory";
import { documentRun, runStages, type RunOutcome } from "./stages/run";
import type { Page } from "./types";

export async function runPipeline(pages: Page[], llm: LlmClient): Promise<RunOutcome> {
  return documentRun(await runStages(memoryOps(pages, llm), "memory"));
}
