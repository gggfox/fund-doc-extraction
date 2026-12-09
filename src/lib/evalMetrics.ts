import type { FieldView } from "./paths";
export type FieldScore = { expected: number; predicted: number; correct: number };

export type Metrics = { precision: number | null; recall: number | null; accuracy: number | null };

export function metrics(s: FieldScore): Metrics {
  return {
    precision: s.predicted === 0 ? null : s.correct / s.predicted,
    recall: s.expected === 0 ? null : s.correct / s.expected,
    accuracy: s.expected === 0 ? null : s.correct / s.expected,
  };
}

export function scoreFields(
  expected: Record<string, unknown>,
  fields: Record<string, FieldView | undefined>,
): Record<string, FieldScore> {
  const out: Record<string, FieldScore> = {};
  for (const [k, want] of Object.entries(expected)) {
    const got = fields[k];
    const predicted = got !== undefined && got.status !== "not_found" && got.value !== null;
    out[k] = { expected: 1, predicted: predicted ? 1 : 0, correct: predicted && got.value === want ? 1 : 0 };
  }
  return out;
}

export function total(scores: Record<string, FieldScore>): FieldScore {
  return Object.values(scores).reduce(
    (a, s) => ({ expected: a.expected + s.expected, predicted: a.predicted + s.predicted, correct: a.correct + s.correct }),
    { expected: 0, predicted: 0, correct: 0 },
  );
}

export function gate(m: Metrics, min: { precision: number; recall: number }): string[] {
  const out: string[] = [];
  if (m.precision !== null && m.precision < min.precision) out.push(`precision ${m.precision} < ${min.precision}`);
  if (m.recall !== null && m.recall < min.recall) out.push(`recall ${m.recall} < ${min.recall}`);
  return out;
}
