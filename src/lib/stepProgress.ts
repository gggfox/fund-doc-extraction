import { CONFIG } from "../config";
import type { GuardResult } from "./guards";
import type { LlmUsage } from "./llm";
import { STAGES, type Stage } from "./stages/types";

export type StepState = "pending" | "running" | "succeeded" | "failed";

export type StepRow = {
  step: Stage;
  state: Exclude<StepState, "pending">;
  attempts: number;
  startedAt: number;
  finishedAt?: number;
  durationMs?: number;
  guards: GuardResult[];
  idempotentHits: number;
  model?: string;
  promptVersion?: string;
  contextPath?: string;
  usage?: LlmUsage;
  error?: string;
  errorCode?: string;
  resumed?: boolean;
};

export type FinishPatch = Partial<Pick<StepRow, "guards" | "model" | "promptVersion" | "contextPath" | "usage" | "error" | "errorCode">>;

export function startRow(prev: StepRow | undefined, step: Stage, now: number): StepRow {
  return {
    step,
    state: "running",
    attempts: (prev?.attempts ?? 0) + 1,
    startedAt: now,
    guards: [],
    idempotentHits: prev?.idempotentHits ?? 0,
  };
}

export function finishRow(
  row: StepRow,
  outcome: "succeeded" | "failed",
  now: number,
  patch: FinishPatch,
): { row: StepRow; idempotentHit: boolean } {
  if (row.state === "succeeded") return { row: { ...row, idempotentHits: row.idempotentHits + 1 }, idempotentHit: true };
  const guards = (patch.guards ?? row.guards).slice(0, CONFIG.limits.maxGuardsPerStep);
  const next: StepRow = {
    ...row,
    ...patch,
    guards,
    state: outcome,
    finishedAt: now,
    durationMs: Math.max(0, now - row.startedAt),
  };
  return { row: next, idempotentHit: false };
}

export type Badge = { label: string; ok: boolean };

export type StepView = {
  step: Stage;
  state: StepState;
  attempts: number;
  startedAt: number | null;
  finishedAt: number | null;
  durationMs: number | null;
  model: string | null;
  promptVersion: string | null;
  costUsd: number | null;
  error: string | null;
  errorCode: string | null;
  badges: Badge[];
};

export function badgesFor(row: StepRow, dedupeHits: number): Badge[] {
  const out: Badge[] = [];
  if (row.step === "ingest" && dedupeHits > 0) out.push({ label: `deduped x${dedupeHits}`, ok: true });
  if (row.resumed) out.push({ label: "resumed", ok: true });
  if (row.idempotentHits > 0) out.push({ label: `idempotent hit x${row.idempotentHits}`, ok: true });
  if (row.contextPath) out.push({ label: `context ${row.contextPath}`, ok: row.contextPath !== "truncated" });
  for (const g of row.guards) {
    if (g.name === "context_fit" && row.contextPath) continue;
    out.push({ label: g.name === "evidence_check" ? `evidence ${g.passed ? "pass" : "fail"}` : g.name, ok: g.passed });
  }
  return out;
}

export function pipelineView(rows: StepRow[], dedupeHits: number): StepView[] {
  const byStep = new Map(rows.map((r) => [r.step, r]));
  return STAGES.map((step) => {
    const r = byStep.get(step);
    if (!r) {
      return {
        step, state: "pending", attempts: 0, startedAt: null, finishedAt: null, durationMs: null,
        model: null, promptVersion: null, costUsd: null, error: null, errorCode: null, badges: [],
      };
    }
    return {
      step,
      state: r.state,
      attempts: r.attempts,
      startedAt: r.startedAt,
      finishedAt: r.finishedAt ?? null,
      durationMs: r.durationMs ?? null,
      model: r.model ?? null,
      promptVersion: r.promptVersion ?? null,
      costUsd: r.usage?.costUsd ?? null,
      error: r.error ?? null,
      errorCode: r.errorCode ?? null,
      badges: badgesFor(r, dedupeHits),
    };
  });
}
