import { describe, expect, it } from "vitest";
import { CONFIG } from "../src/config";
import { detectVariant, FORM_VARIANTS, isFormVariant, normalizeFooter, VARIANT_PATTERNS } from "../src/lib/lpaVariant";

const footer = (text: string, page = 1) => ({ page, text });

describe("detectVariant", () => {
  it("has a pattern for each known variant", () => {
    expect(Object.keys(VARIANT_PATTERNS).sort()).toEqual([...FORM_VARIANTS].sort());
  });

  it.each([
    ["form_a", "Form LPA-A (rev. 2019) Page 3 of 90"],
    ["form_b", "B-LPA 2021 | Confidential"],
    ["form_c", "LP Agreement Form C - 4 of 70"],
    ["form_d", "Fund Form D-17 / page 2"],
  ] as const)("finds %s from one footer", (variant, text) => {
    expect(detectVariant([footer(text)])).toEqual({ variant, pages: 1 });
  });

  it.each([
    ["form_a", "Form LPA\u2013A (rev. 2019)"],
    ["form_a", "Form\u00a0LPA\u2011A"],
    ["form_a", "FORM  LPA-\u200bA"],
    ["form_b", "B\u2013LPA 2021 | Confidential"],
    ["form_b", "B-LPA\u00a02021"],
    ["form_d", "Fund Form D\u201417"],
    ["form_c", "LP Agreement\u2009Form\u00a0C"],
  ] as const)("finds %s despite Unicode dashes and spaces in %j", (variant, text) => {
    expect(detectVariant([footer(text)]).variant).toBe(variant);
  });

  it("normalizes dashes, invisible marks and spaces", () => {
    expect(normalizeFooter("A\u2013B\u00adC\u00a0\u00a0D\n E")).toBe("A-BC D E");
  });

  it("does not match a page number footer such as a schedule label", () => {
    expect(detectVariant([footer("Schedule A\u20131"), footer("Kansas City, MO 4-1 | B-1", 2)]).variant).toBe("unknown");
  });

  it("counts the pages that match", () => {
    const footers = [1, 2, 3].map((p) => footer(`Form LPA-A page ${p}`, p));
    expect(detectVariant([...footers, footer("Page 4", 4)])).toEqual({ variant: "form_a", pages: 3 });
  });

  it("returns unknown when no footer matches", () => {
    expect(detectVariant([footer("Page 1 of 9"), footer("Acme Fund")])).toEqual({ variant: "unknown", pages: 0 });
  });

  it("returns unknown when there is no footer", () => {
    expect(detectVariant([])).toEqual({ variant: "unknown", pages: 0 });
  });

  it("returns unknown when footers name two variants", () => {
    expect(detectVariant([footer("Form LPA-A"), footer("B-LPA 2021", 2)])).toEqual({ variant: "unknown", pages: 0 });
  });

  it("ignores text after the footer character limit", () => {
    const padded = `${"x".repeat(CONFIG.limits.maxFooterChars)} Form LPA-A`;
    expect(detectVariant([footer(padded)]).variant).toBe("unknown");
  });

  it("reads at most maxPages footers", () => {
    const many = Array.from({ length: CONFIG.limits.maxPages + 5 }, (_, i) => footer("Form LPA-A", i + 1));
    expect(detectVariant(many).pages).toBe(CONFIG.limits.maxPages);
  });

  it("guards the variant names", () => {
    expect(isFormVariant("form_a")).toBe(true);
    expect(isFormVariant("unknown")).toBe(true);
    expect(isFormVariant("form_z")).toBe(false);
  });
});
