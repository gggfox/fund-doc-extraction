import { MODEL_STEPS, ModelIdSchema, modelPrice, type ModelPrice, type ModelStep } from "./modelConfig";

export type ModelDraft = Record<ModelStep, string>;

export type DraftChange = { step: ModelStep; from: string; to: string; price: ModelPrice | null };

export type DraftReview = { changes: DraftChange[]; errors: Partial<Record<ModelStep, string>> };

export function draftFromRows(rows: readonly { step: ModelStep; model: string }[]): ModelDraft {
  const modelOf = (step: ModelStep) => rows.find((r) => r.step === step)?.model ?? "";
  return { classify: modelOf("classify"), extract: modelOf("extract"), verify: modelOf("verify") };
}

export function reviewDraft(current: ModelDraft, draft: ModelDraft): DraftReview {
  const changes: DraftChange[] = [];
  const errors: Partial<Record<ModelStep, string>> = {};
  for (const step of MODEL_STEPS) {
    const text = draft[step].trim();
    if (text === current[step]) continue;
    const parsed = ModelIdSchema.safeParse(text);
    if (!parsed.success) {
      errors[step] = parsed.error.issues[0]?.message ?? "Model id is not valid.";
      continue;
    }
    changes.push({ step, from: current[step], to: parsed.data, price: modelPrice(parsed.data) });
  }
  return { changes, errors };
}

export function formatPrice(price: ModelPrice | null, unknown: string): string {
  return price === null ? unknown : `$${price.input} in / $${price.output} out`;
}
