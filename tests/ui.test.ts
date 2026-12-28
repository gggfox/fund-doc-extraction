import { describe, expect, it } from "vitest";
import { formatValue, parseCorrection, reviewItems } from "../src/lib/reviewQueue";

const field = (value: unknown) => ({ value, status: "found", evidence: { quote: "q", page: 1 }, confidence: 0.9 });

describe("reviewItems", () => {
  it("keeps only fields with issues", () => {
    const fields = { name: field("A"), tin: field("1") };
    const items = reviewItems(fields, [{ path: "tin", code: "ambiguous", message: "m" }]);
    expect(items.map((i) => i.path)).toEqual(["tin"]);
    expect(items[0]?.issues).toHaveLength(1);
  });
});

describe("parseCorrection", () => {
  it("keeps the type of the original value", () => {
    expect(parseCorrection(1, "1,250.5")).toEqual({ ok: true, value: 1250.5 });
    expect(parseCorrection(1, "abc").ok).toBe(false);
    expect(parseCorrection(true, "false")).toEqual({ ok: true, value: false });
    expect(parseCorrection(true, "maybe").ok).toBe(false);
    expect(parseCorrection("x", " y ")).toEqual({ ok: true, value: "y" });
    expect(parseCorrection(null, " ").ok).toBe(false);
  });
  it("formats values", () => {
    expect(formatValue(null)).toBe("");
    expect(formatValue(3)).toBe("3");
    expect(formatValue("s")).toBe("s");
  });
});
