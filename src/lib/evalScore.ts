import { getByPath } from "./paths";
import type { Label } from "./labels";
import { normalize } from "./verify";

export type LabelScore = {
  labels: number;
  expected: number;
  predicted: number;
  correct: number;
  abstainOk: number;
  pageChecked: number;
  pageCorrect: number;
};

export type ScoreMetrics = {
  precision: number | null;
  recall: number | null;
  accuracy: number | null;
  pageAccuracy: number | null;
};

export const EMPTY_SCORE: LabelScore = { labels: 0, expected: 0, predicted: 0, correct: 0, abstainOk: 0, pageChecked: 0, pageCorrect: 0 };

type Got = { value?: unknown; status?: string; evidence?: { page?: number } | null } | undefined;

export function valuesEqual(a: unknown, b: unknown): boolean {
  if (typeof a === "number" && typeof b === "number") return Math.abs(a - b) < 1e-9;
  if (typeof a === "string" && typeof b === "string") return normalize(a) === normalize(b);
  return a === b;
}

const hasValue = (g: Got): g is NonNullable<Got> => g !== undefined && g.status !== "not_found" && g.value !== null && g.value !== undefined;

export function scoreLabel(label: Label, got: Got): LabelScore {
  const predicted = hasValue(got);
  const base = { ...EMPTY_SCORE, labels: 1, predicted: predicted ? 1 : 0 };
  if (label.status === "not_found") return { ...base, abstainOk: predicted ? 0 : 1 };
  const correct = label.status === "ambiguous" ? got?.status === "ambiguous" : predicted && valuesEqual(got.value, label.value);
  const pageChecked = correct && label.page !== undefined ? 1 : 0;
  return {
    ...base,
    expected: 1,
    correct: correct ? 1 : 0,
    pageChecked,
    pageCorrect: pageChecked === 1 && got?.evidence?.page === label.page ? 1 : 0,
  };
}

export function addScores(a: LabelScore, b: LabelScore): LabelScore {
  return {
    labels: a.labels + b.labels,
    expected: a.expected + b.expected,
    predicted: a.predicted + b.predicted,
    correct: a.correct + b.correct,
    abstainOk: a.abstainOk + b.abstainOk,
    pageChecked: a.pageChecked + b.pageChecked,
    pageCorrect: a.pageCorrect + b.pageCorrect,
  };
}

export function scoreLabels(labels: Label[], fields: unknown): Record<string, LabelScore> {
  const out: Record<string, LabelScore> = {};
  for (const label of labels) out[label.path] = scoreLabel(label, getByPath(fields ?? {}, label.path) as Got);
  return out;
}

export function sumScores(scores: Iterable<LabelScore>): LabelScore {
  let t = EMPTY_SCORE;
  for (const s of scores) t = addScores(t, s);
  return t;
}

const ratio = (n: number, d: number) => (d === 0 ? null : n / d);

export function scoreMetrics(s: LabelScore): ScoreMetrics {
  return {
    precision: ratio(s.correct, s.predicted),
    recall: ratio(s.correct, s.expected),
    accuracy: ratio(s.correct + s.abstainOk, s.labels),
    pageAccuracy: ratio(s.pageCorrect, s.pageChecked),
  };
}
