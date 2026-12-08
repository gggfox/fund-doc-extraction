import { describe, expect, it } from "vitest";
import { buildRefGraph, contextForQuote, contextForSection, splitSections } from "../src/lib/refgraph";

const LPA = `
1. Definitions
"Committed Capital" means the amount a Partner agrees to contribute under Section 3.1.
"Management Fee" has the meaning given in Section 4.2.
2. Formation
The Partnership is formed under the laws of Delaware.
3. Capital
3.1 Commitments
Each Partner commits capital as set out in Schedule A.
3.2 Calls
Calls are made as described in Sections 3.1 and 5.
4. Fees
4.2 Management Fee
The Partnership pays a fee of 2% of Committed Capital per year, as defined in Section 4.3.
4.3 Step-down
After the fifth anniversary the fee falls to 1.5%, subject to Section 9.9.
5. Distributions
Carried interest is 20% after the Hurdle in Section 4.2.
`;

describe("refgraph", () => {
  it("splits sections by number", () => {
    const ids = splitSections(LPA).map((s) => s.id);
    expect(ids).toEqual(["1", "2", "3", "3.1", "3.2", "4", "4.2", "4.3", "5"]);
  });

  it("finds Section references, lists, and ignores unknown sections", () => {
    const g = buildRefGraph(LPA);
    expect([...g.refs.get("3.2")!].sort()).toEqual(["3.1", "5"]);
    expect(g.refs.get("4.3")!.has("9.9")).toBe(false);
  });

  it("finds defined terms and links uses to the defining section", () => {
    const g = buildRefGraph(LPA);
    expect(g.definitions.get("Committed Capital")).toBe("1");
    expect(g.refs.get("4.2")!.has("1")).toBe(true);
  });

  it("returns a field section plus referenced sections", () => {
    const g = buildRefGraph(LPA);
    const ctx = contextForQuote(g, "a fee of 2% of Committed Capital per year");
    expect(ctx?.section.id).toBe("4.2");
    expect(ctx?.referenced.map((s) => s.id).sort()).toEqual(["1", "4.3"]);
  });

  it("limits depth and size", () => {
    const g = buildRefGraph(LPA);
    expect(contextForSection(g, "4.2", { maxSections: 1 })?.referenced).toHaveLength(1);
    const deep = contextForSection(g, "4.2", { depth: 2 })!;
    expect(deep.referenced.map((s) => s.id)).toContain("3.1");
  });

  it("returns undefined for unknown input", () => {
    const g = buildRefGraph(LPA);
    expect(contextForSection(g, "99")).toBeUndefined();
    expect(contextForQuote(g, "not in the text")).toBeUndefined();
  });
});
