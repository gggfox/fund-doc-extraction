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

  it("types edges and follows no loop on a cycle", () => {
    const g = buildRefGraph(LPA);
    const find = (type: string, from: string, to: string) =>
      g.edges.some((e) => e.type === type && e.from === from && e.to === to);
    expect(find("subject-to", "4.3", "9.9")).toBe(false);
    expect(find("defines", "1", "Committed Capital")).toBe(true);
    expect(find("uses", "4.2", "1")).toBe(true);
    const loop = buildRefGraph("1. Alpha\nSee Section 2.\n2. Beta\nSee Section 1.\n");
    expect(contextForSection(loop, "1", { depth: 5 })?.referenced.map((s) => s.id)).toEqual(["2"]);
  });

  it("marks subject-to edges", () => {
    const g = buildRefGraph("5. Carry\nCarry is 20%, subject to Section 8.3 and see Section 6.\n6. Other\nText.\n8.3 Limits\nCap.\n");
    expect(g.edges.find((e) => e.to === "8.3")?.type).toBe("subject-to");
    expect(g.edges.find((e) => e.to === "6")?.type).toBe("uses");
  });

  it("records override scope and precedence, and adds overriders to the context", () => {
    const g = buildRefGraph(
      "5. Carry\nCarry is 20%.\n8. Amendment No. 1\nUnder Section 5 the carry is 15%.\n9. Side Letter\nFor this LP, Section 5 carry is 10%.\n",
    );
    const overrides = g.edges.filter((e) => e.type === "overrides");
    expect(overrides).toEqual([
      { type: "overrides", from: "8", to: "5", scope: "all_lps", precedence: 1 },
      { type: "overrides", from: "9", to: "5", scope: "one_lp", precedence: 2 },
    ]);
    expect(contextForSection(g, "5")?.referenced.map((s) => s.id)).toEqual(["9", "8"]);
  });

  it("applies node and edge limits", () => {
    const text = "1. A\nSee Section 2 and Section 3.\n2. B\nSee Section 1.\n3. C\nSee Section 1.\n";
    const nodes = buildRefGraph(text, { maxNodes: 2, maxEdges: 100 });
    expect(nodes.sections).toHaveLength(2);
    expect(nodes.truncated).toBe(true);
    const edges = buildRefGraph(text, { maxNodes: 10, maxEdges: 1 });
    expect(edges.edges).toHaveLength(1);
    expect(edges.truncated).toBe(true);
    expect(buildRefGraph(text).truncated).toBe(false);
  });
});
