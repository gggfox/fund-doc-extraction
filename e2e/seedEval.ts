import { readFileSync } from "node:fs";
import { ConvexHttpClient } from "convex/browser";
import { api } from "../convex/_generated/api";
import { buildConfusion } from "../src/lib/evalConfusion";
import { buildReport } from "../src/lib/evalReport";
import { readE2EEnv } from "./env";

function convexUrl(): string {
  const env = readE2EEnv();
  if (env.E2E_CONVEX_URL) return env.E2E_CONVEX_URL;
  const line = readFileSync(".env.local", "utf8").split("\n").find((l) => l.startsWith("VITE_CONVEX_URL="));
  if (!line) throw new Error("No Convex URL. Set E2E_CONVEX_URL or run npm run e2e:backend.");
  return line.slice("VITE_CONVEX_URL=".length).trim();
}

export const WRONG_FIELD = "tin";

const field = (path: string, predicted: number, correct: number) => ({
  path,
  labels: 4,
  expected: 4,
  predicted,
  correct,
  abstainOk: 0,
  pageChecked: 0,
  pageCorrect: 0,
  precision: correct / predicted,
  recall: correct / 4,
  accuracy: correct / 4,
  pageAccuracy: null,
});

export const SEED_MODELS = { classify: "openai/gpt-4o-mini", extract: "openai/gpt-4o" };
export const OTHER_MODELS = { classify: "typesafe/jev-router", extract: "openai/gpt-4o" };

export async function seedEvalRun(): Promise<void> {
  await recordRun(OTHER_MODELS);
  await recordRun(SEED_MODELS);
}

async function recordRun(models: { classify: string; extract: string }): Promise<void> {
  const report = buildReport([]);
  const perField = [field("legal_name", 4, 4), field(WRONG_FIELD, 4, 3)];
  const confusion = buildConfusion([
    { expected: "w9", predicted: "w9" },
    { expected: "w9", predicted: "w9" },
    { expected: "lpa", predicted: "lpa" },
    { expected: "lpa", predicted: "other" },
    { expected: "other", predicted: "other" },
  ]);
  await new ConvexHttpClient(convexUrl()).mutation(api.evals.record, {
    token: readE2EEnv().E2E_EVAL_TOKEN,
    startedAt: Date.now(),
    gitSha: "e2e0000000000000",
    layer: "local",
    mode: "recorded",
    promptVersion: "e2e",
    schemaVersions: { w9: 1 },
    models,
    perField,
    total: { ...report.total, labels: 8, expected: 8, predicted: 8, correct: 7, precision: 7 / 8, recall: 7 / 8, accuracy: 7 / 8 },
    cases: [],
    costUsd: 0.0123,
    avgLatencyMs: 800,
    maxLatencyMs: 1200,
    confusion,
    gate: { passed: false, problems: ["tin: precision 0.75 < 1"] },
  });
}
