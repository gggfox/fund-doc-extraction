import { CONFIG } from "../config";
import { LpaFeeTermsSchema, type LpaFeeTerms } from "./schemas/lpa";
import { VARIANT_PROFILES } from "./lpaVariantProfiles";
import type { FormVariant } from "./lpaVariant";
import type { Issue } from "./types";

const label = (s: string | null): string | null =>
  s === null ? null : s.toLowerCase().replace(/\s+/g, " ").replace(/[.,;:]+$/, "").trim();

function outOfRange(path: string, value: number | null, max: number): Issue[] {
  if (value === null || (value >= 0 && value <= max)) return [];
  return [{ path, code: "rule_out_of_range", message: `Value ${value} is outside 0 to ${max}.` }];
}

const NON_MANAGEMENT_FEE = /\b(administrative|servicing|incentive|performance)\b/i;
const MANAGEMENT_FEE = /\b(management|advisory)\s+fees?\b/i;

function feeNameIssues(steps: LpaFeeTerms["management_fee_schedule"]): Issue[] {
  return steps.flatMap((s, i) => {
    const quote = s.rate_pct.evidence?.quote ?? "";
    if (!NON_MANAGEMENT_FEE.test(quote) || MANAGEMENT_FEE.test(quote)) return [];
    return [
      {
        path: `management_fee_schedule[${i}].rate_pct`,
        code: "rule_fee_not_management",
        message: "The evidence names an administrative, servicing or incentive fee. It does not name a management fee.",
      },
    ];
  });
}

function scheduleIssues(steps: LpaFeeTerms["management_fee_schedule"]): Issue[] {
  const issues: Issue[] = [];
  if (steps.length === 0) {
    issues.push({ path: "management_fee_schedule", code: "rule_no_fee_schedule", message: "No fee period found." });
  }
  issues.push(...feeNameIssues(steps));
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

function variantIssues(d: LpaFeeTerms, variant: FormVariant | undefined): Issue[] {
  const profile = Object.entries(VARIANT_PROFILES).find(([k]) => k === variant)?.[1];
  if (!profile) return [];
  const issues: Issue[] = [];
  const steps = d.management_fee_schedule.slice(0, CONFIG.limits.maxEvalFields);
  steps.forEach((s, i) => {
    const basis = s.basis.value;
    if (basis !== null && !profile.allowedBases.some((b) => b === basis)) {
      issues.push({
        path: `management_fee_schedule[${i}].basis`,
        code: "rule_variant_basis",
        message: `Form ${variant} does not use the fee basis "${basis}".`,
      });
    }
  });
  if (steps.length > profile.maxFeeSteps) {
    issues.push({
      path: "management_fee_schedule",
      code: "rule_variant_fee_steps",
      message: `Form ${variant} has at most ${profile.maxFeeSteps} fee periods. The extraction has ${steps.length}.`,
    });
  }
  if (profile.mfnExpected && d.mfn_clause_present.value === false) {
    issues.push({
      path: "mfn_clause_present",
      code: "rule_variant_mfn_missing",
      message: `Form ${variant} always has a most favored nation clause. The extraction says it has none.`,
    });
  }
  return issues;
}

export function lpaRules(doc: unknown, variant?: FormVariant): Issue[] {
  const d = LpaFeeTermsSchema.parse(doc);
  return [
    ...scheduleIssues(d.management_fee_schedule),
    ...outOfRange("carry_pct", d.carry_pct.value, CONFIG.rules.maxCarryPct),
    ...outOfRange("hurdle_pct", d.hurdle_pct.value, CONFIG.rules.maxHurdlePct),
    ...sideLetterIssues(d),
    ...variantIssues(d, variant),
  ];
}
