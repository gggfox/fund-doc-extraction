import { COPY } from "../copy";

type Stage = keyof typeof COPY.steps;
const STAGES: Stage[] = ["ingest", "scan", "parse", "classify", "evidence", "extract", "verify", "review", "store", "evaluate"];

export type ProtoStep = {
  step: Stage;
  state: "succeeded" | "failed" | "running" | "pending";
  attempts: number;
  startedAt: number;
  durationMs: number;
  model: string | null;
  errorCode: string | null;
  error: string | null;
  resumed: boolean;
  costUsd: number | null;
  tokens: number | null;
  guards: { name: string; passed: boolean }[];
};

export type ProtoJob = { id: string; filename: string; at: number; steps: ProtoStep[] };

const T0 = Date.UTC(2026, 11, 13, 15, 2, 11);
const DURATIONS = [180, 940, 3200, 2100, 1500, 9800, 2400, 0, 0, 0];

function stateOf(i: number, failAt: number): ProtoStep["state"] {
  if (i < failAt) return "succeeded";
  return i === failAt ? "failed" : "pending";
}

const modelOf = (failed: boolean) => (failed ? "google/gemini-2.5-flash" : "anthropic/claude-sonnet-4");
const durationOf = (i: number, ran: boolean) => (ran ? DURATIONS[i] ?? 0 : 0);
const guardsOf = (step: Stage, ran: boolean, failed: boolean) => (step === "extract" && ran ? [{ name: "schema", passed: !failed }, { name: "page-range", passed: true }] : []);

function stepFor(job: number, i: number, failAt: number): ProtoStep {
  const step = STAGES[i] ?? "ingest";
  const state = stateOf(i, failAt);
  const ran = state !== "pending";
  const failed = state === "failed";
  const llm = ran && (step === "classify" || step === "extract" || step === "verify");
  const priced = llm && !failed;
  return {
    step,
    state,
    attempts: failed ? 3 : Number(ran),
    startedAt: ran ? T0 + job * 600_000 + i * 2500 : 0,
    durationMs: durationOf(i, ran),
    model: llm ? modelOf(failed) : null,
    errorCode: failed ? "llm_timeout" : null,
    error: failed ? "Model call timed out after 60 s. Fallback chain used: sonnet-4, gemini-2.5-flash." : null,
    resumed: job === 0 && step === "parse",
    costUsd: priced ? 0.0123 : null,
    tokens: priced ? 5120 : null,
    guards: guardsOf(step, ran, failed),
  };
}

const FILES = ["w9-acme-fund.pdf", "lpa-northwind-2026.pdf", "capital-call-q3.pdf", "k1-2025-bluepeak.pdf", "side-letter-orion.pdf", "w9-scan-blurry.pdf"];
const FAIL_AT = [5, 99, 3, 99, 2, 1];

export const PROTO_JOBS: ProtoJob[] = FILES.map((filename, job) => ({
  id: `job${job}`,
  filename,
  at: T0 + job * 600_000,
  steps: STAGES.map((_, i) => stepFor(job, i, FAIL_AT[job] ?? 99)),
}));
