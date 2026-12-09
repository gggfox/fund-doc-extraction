import { CONFIG } from "../config";
import { LpaFeeTermsSchema, type LpaFeeTerms } from "./schemas/lpa";
import type { Issue } from "./types";

const label = (s: string | null): string | null =>
  s === null ? null : s.toLowerCase().replace(/\s+/g, " ").replace(/[.,;:]+$/, "").trim();

function outOfRange(path: string, value: number | null, max: number): Issue[] {
  if (value === null || (value >= 0 && value <= max)) return [];
  return [{ path, code: "rule_out_of_range", message: `Value ${value} is outside 0 to ${max}.` }];
}

function scheduleIssues(steps: LpaFeeTerms["management_fee_schedule"]): Issue[] {
  const issues: Issue[] = [];
  if (steps.length === 0) {
    issues.push({ path: "management_fee_schedule", code: "rule_no_fee_schedule", message: "No fee period found." });
  }
  steps.forEach((s, i) => {
    issues.push(...outOfRange(`management_fee_schedule[${i}].rate_pct`, s.rate_pct.value, CONFIG.rules.maxFeePct));
    const prev = steps[i - 1];
    if (!prev) return;
    const end = label(prev.period_end.value);
    const start = label(s.period_start.value);
    if (end !== null && start !== null && end !== start) {
      issues.push({
        path: `management_fee_schedule[${i}].period_start`,
        code: "rule_periods_not_contiguous",
        message: `Period starts at "${start}" but the period before ends at "${end}".`,
      });
    }
    const rate = s.rate_pct.value;
    const before = prev.rate_pct.value;
    if (s.step_down.value === true && rate !== null && before !== null && rate >= before) {
      issues.push({
        path: `management_fee_schedule[${i}].step_down`,
        code: "rule_step_down_not_lower",
        message: "Step-down is true but the rate is not lower than the rate before.",
      });
    }
  });
  return issues;
}

function sideLetterIssues(d: LpaFeeTerms): Issue[] {
  const side = d.side_letter_fee_pct.value;
  if (side === null) return [];
  const issues = outOfRange("side_letter_fee_pct", side, CONFIG.rules.maxFeePct);
  const rates = d.management_fee_schedule.map((s) => s.rate_pct.value).filter((r): r is number => r !== null);
  if (rates.length > 0 && side >= Math.max(...rates)) {
    issues.push({
      path: "side_letter_fee_pct",
      code: "rule_side_letter_not_lower",
      message: "Side letter fee is not lower than the highest fee in the schedule.",
    });
  }
  return issues;
}

export function lpaRules(doc: unknown): Issue[] {
  const d = LpaFeeTermsSchema.parse(doc);
  return [
    ...scheduleIssues(d.management_fee_schedule),
    ...outOfRange("carry_pct", d.carry_pct.value, CONFIG.rules.maxCarryPct),
    ...outOfRange("hurdle_pct", d.hurdle_pct.value, CONFIG.rules.maxHurdlePct),
    ...sideLetterIssues(d),
  ];
}
