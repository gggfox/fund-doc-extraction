import { z } from "zod";
import { fieldSchema } from "../types";

// TODO: fee terms often sit in several sections and use defined terms.
// Use refgraph.ts to pass the field's section and the sections it references.
export const FeeStepSchema = z.object({
  rate_pct: fieldSchema(z.number()),
  basis: fieldSchema(z.enum(["committed_capital", "invested_capital", "nav", "other"])),
  period_start: fieldSchema(z.string()),
  period_end: fieldSchema(z.string()),
  step_down: fieldSchema(z.boolean()),
});

export const LpaFeeTermsSchema = z.object({
  management_fee_schedule: z.array(FeeStepSchema),
  carry_pct: fieldSchema(z.number()),
  hurdle_pct: fieldSchema(z.number()),
});
export type LpaFeeTerms = z.infer<typeof LpaFeeTermsSchema>;
