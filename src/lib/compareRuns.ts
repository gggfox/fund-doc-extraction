import { CONFIG } from "../config";
import { formatValue } from "./reviewQueue";
import { collectFields } from "./verify";

export type RunInput = {
  _id: string;
  _creationTime: number;
  docType: string;
  status: string;
  promptVersion: string;
  schemaVersion: number;
  promptHash?: string;
  schemaHash?: string;
  models: { classify: string; extract: string };
  fields: unknown;
  costUsd: number | null;
};

export type RunSide = {
  runId: string;
  createdAt: number;
  docType: string;
  status: string;
  promptVersion: string;
  schemaVersion: number;
  promptHash: string | null;
  schemaHash: string | null;
  classifyModel: string;
  extractModel: string;
  costUsd: number | null;
};

export type FieldSide = { value: string; status: string; confidence: number };
export type FieldDiffKind = "changed" | "added" | "removed";
export type FieldDiff = { path: string; kind: FieldDiffKind; a: FieldSide | null; b: FieldSide | null };

export type VersionKey =
  | "docType"
  | "promptVersion"
  | "schemaVersion"
  | "promptHash"
  | "schemaHash"
  | "classifyModel"
  | "extractModel";
export const VERSION_KEYS: readonly VersionKey[] = [
  "docType",
  "promptVersion",
  "schemaVersion",
  "promptHash",
  "schemaHash",
  "classifyModel",
  "extractModel",
];

export type Comparison = {
  a: RunSide;
  b: RunSide;
  differing: VersionKey[];
  diffs: FieldDiff[];
  total: number;
  same: number;
  limit: number;
  truncated: boolean;
};

function sideOf(run: RunInput): RunSide {
  return {
    runId: run._id,
    createdAt: run._creationTime,
    docType: run.docType,
    status: run.status,
    promptVersion: run.promptVersion,
    schemaVersion: run.schemaVersion,
    promptHash: run.promptHash ?? null,
    schemaHash: run.schemaHash ?? null,
    classifyModel: run.models.classify,
    extractModel: run.models.extract,
    costUsd: run.costUsd,
  };
}

function fieldMap(fields: unknown): Map<string, FieldSide> {
  const out = new Map<string, FieldSide>();
  for (const [path, f] of collectFields(fields)) {
    out.set(path, { value: formatValue(f.value), status: f.status, confidence: f.confidence });
  }
  return out;
}

function diffOf(path: string, a: FieldSide | undefined, b: FieldSide | undefined): FieldDiff | null {
  if (a && !b) return { path, kind: "removed", a, b: null };
  if (!a && b) return { path, kind: "added", a: null, b };
  if (a && b && (a.value !== b.value || a.status !== b.status)) return { path, kind: "changed", a, b };
  return null;
}

export function compareRuns(runA: RunInput, runB: RunInput, limit: number = CONFIG.limits.maxCompareFields): Comparison {
  const a = sideOf(runA);
  const b = sideOf(runB);
  const fa = fieldMap(runA.fields);
  const fb = fieldMap(runB.fields);
  const all = [...new Set([...fa.keys(), ...fb.keys()])];
  const paths = all.slice(0, limit);
  const diffs = paths.flatMap((path) => diffOf(path, fa.get(path), fb.get(path)) ?? []);
  return {
    a,
    b,
    differing: VERSION_KEYS.filter((k) => a[k] !== b[k]),
    diffs,
    total: paths.length,
    same: paths.length - diffs.length,
    limit,
    truncated: all.length > limit,
  };
}

export const COMPARE_ERRORS = ["not_found", "different_documents", "same_run"] as const;
export type CompareError = (typeof COMPARE_ERRORS)[number];

export function checkPair(a: { _id: string; jobId: string } | null, b: { _id: string; jobId: string } | null): CompareError | null {
  if (!a || !b) return "not_found";
  if (a._id === b._id) return "same_run";
  if (a.jobId !== b.jobId) return "different_documents";
  return null;
}
