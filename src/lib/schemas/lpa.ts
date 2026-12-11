import { z } from "zod";
import { fieldSchema } from "../types";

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
  side_letter_fee_pct: fieldSchema(z.number()),
  mfn_clause_present: fieldSchema(z.boolean()),
});
export type LpaFeeTerms = z.infer<typeof LpaFeeTermsSchema>;

export const LPA_PROMPT_VERSION = "2026-12-11.1";

export const LPA_INSTRUCTIONS = `Extract fee terms from a limited partnership agreement (LPA).
- management_fee_schedule: one item for each fee period, in time order.
  - rate_pct: the annual rate as a percent. Write 2 for "2%". Never write 0.02.
  - basis: the amount the rate applies to.
  - period_start and period_end: copy the boundary words of the text, for example "Initial Closing Date" or "end of the Investment Period".
  - The period_end of one item must use the same words as the period_start of the next item.
  - step_down: true when the rate is lower than in the item before.
- carry_pct: the carried interest percent of profits.
- hurdle_pct: the preferred return percent.
- side_letter_fee_pct: the fee rate a side letter gives to one limited partner. Use not_found when no side letter sets a rate.
- mfn_clause_present: true when the text has a most favored nation clause.
When a term uses a defined term or says "as defined in Section X", read that section and use its value.
When the text does not state a value, use status not_found with value null. Never guess.`;

export const LPA_KEYWORDS = [
  "management fee",
  "carried interest",
  "carry",
  "preferred return",
  "hurdle",
  "investment period",
  "committed capital",
  "invested capital",
  "side letter",
  "most favored",
  "step down",
  "step-down",
];
