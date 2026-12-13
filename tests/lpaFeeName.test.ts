import { describe, expect, it } from "vitest";
import { lpaRules } from "../src/lib/lpaRules";
import { LPA_INSTRUCTIONS, LPA_PROMPT_VERSION } from "../src/lib/schemas/lpa";
import { loadGoldenCases } from "../src/lib/goldenLoad";

const field = (value: unknown, quote?: string) => ({
  value,
  status: value === null ? "not_found" : "found",
  evidence: quote ? { quote, page: 9 } : null,
  confidence: 0.9,
});

const feeDoc = (quote: string) => ({
  management_fee_schedule: [
    {
      rate_pct: field(0.25, quote),
      basis: field("nav", quote),
      period_start: field(null),
      period_end: field(null),
      step_down: field(false),
    },
  ],
  carry_pct: field(null),
  hurdle_pct: field(null),
  side_letter_fee_pct: field(null),
  mfn_clause_present: field(null),
});

const adminQuote = "The administrative fee initially shall equal 1/12 of 0.25% (0.25% per year) of month-end adjusted Net Assets";
const codes = (doc: unknown) => lpaRules(doc).map((i) => i.code);

describe("management fee name rule", () => {
  it("rejects a fee row whose evidence is an administrative fee", () => {
    expect(codes(feeDoc(adminQuote))).toContain("rule_fee_not_management");
  });

  it("accepts a fee row whose evidence names a management fee", () => {
    expect(codes(feeDoc("The Partnership pays the General Partner a management fee of 2% per year of committed capital"))).not.toContain(
      "rule_fee_not_management",
    );
  });

  it("accepts a fee row with no evidence quote", () => {
    expect(codes(feeDoc(""))).not.toContain("rule_fee_not_management");
  });

  it("states the fee name rule in the prompt and changes the prompt version", () => {
    expect(LPA_INSTRUCTIONS).toContain("administrative");
    expect(LPA_INSTRUCTIONS).toContain("its own rate");
    expect(LPA_PROMPT_VERSION).not.toBe("2026-12-11.1");
  });

  it("has a committed eval case with the Para 9(b) text and a not_found label", () => {
    const c = loadGoldenCases("fixtures/eval").find((g) => g.name === "lpa-admin-fee-not-management-fee");
    expect(c?.pages.map((p) => p.text).join(" ")).toContain("1/12 of 0.25%");
    expect(c?.labels?.find((l) => l.path === "management_fee_schedule[0].rate_pct")?.status).toBe("not_found");
  });
});
