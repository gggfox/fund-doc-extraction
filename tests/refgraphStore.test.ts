import workflow from "@convex-dev/workflow/test";
import { convexTest } from "convex-test";
import { describe, expect, it } from "vitest";
import { internal } from "../convex/_generated/api";
import schema from "../convex/schema";
import { CONFIG } from "../src/config";
import { buildRefGraph } from "../src/lib/refgraph";
import { graphRows } from "../src/lib/refgraphRows";
import { expandWithReferences, refGraphOfPages } from "../src/lib/stages/evidence";

const modules = import.meta.glob("../convex/**/*.*s");

const LPA = `
1. Definitions
"Hurdle Rate" means 8 percent.
2. Carry
Carry is 20 percent over the Hurdle Rate, subject to Section 3.
3. Limits
Carry is capped as in Section 4.
4. Cap
The cap is 25 percent.
5. Side Letter
This side letter changes Section 2.
`;

function chain(length: number): string {
  return Array.from({ length }, (_, i) => `${i + 1}. Part ${i + 1}\nSee Section ${i + 2} for details.`).join("\n");
}

describe("graphRows", () => {
  it("maps nodes and typed edges with override scope", () => {
    const rows = graphRows(buildRefGraph(LPA));
    expect(rows.nodes.map((n) => n.sectionId)).toEqual(["1", "2", "3", "4", "5"]);
    expect(rows.edges).toContainEqual({ type: "subject-to", from: "2", to: "3" });
    expect(rows.edges).toContainEqual({ type: "overrides", from: "5", to: "2", scope: "one_lp", precedence: 2 });
    expect(rows.truncated).toBe(false);
  });

  it("marks the rows truncated when the graph hit a limit", () => {
    const rows = graphRows(buildRefGraph(chain(6), { maxNodes: 3, maxEdges: 2 }));
    expect(rows.nodes).toHaveLength(3);
    expect(rows.edges.length).toBeLessThanOrEqual(2);
    expect(rows.truncated).toBe(true);
  });
});

describe("evidence follows edges", () => {
  it("follows references to depth 2", () => {
    const text = chain(6);
    const ids = expandWithReferences(text, [{ id: "1", title: "Part 1", start: 0, end: 1, text: "" }]).map((s) => s.id);
    expect(ids).toEqual(["1", "2", "3"]);
    expect(CONFIG.limits.refDepth).toBe(2);
  });

  it("adds at most refMaxSections sections", () => {
    const refs = Array.from({ length: 12 }, (_, i) => `Section ${i + 2}`).join(", ");
    const text = `1. Main\nSee ${refs}.\n` + Array.from({ length: 12 }, (_, i) => `${i + 2}. Part\nText.`).join("\n");
    const added = expandWithReferences(text, [{ id: "1", title: "Main", start: 0, end: 1, text: "" }]).filter((s) => s.id !== "1");
    expect(added.length).toBeLessThanOrEqual(CONFIG.limits.refMaxSections);
  });

  it("builds the graph from stored pages", () => {
    const graph = refGraphOfPages([{ page: 1, text: LPA }]);
    expect(graph.definitions.get("Hurdle Rate")).toBe("1");
  });
});

describe("reference graph storage", () => {
  async function seed(t: ReturnType<typeof setup>, slug: string) {
    const tenantId = await t.mutation(internal.tenants.create, { slug, name: slug });
    const jobId = await t.run(async (ctx) => {
      const storageId = await ctx.storage.store(new Blob(["x"]));
      return ctx.db.insert("jobs", { tenantId, storageId, filename: "a.pdf", sha256: slug, status: "extracting" });
    });
    return { tenantId, jobId };
  }

  function setup() {
    const t = convexTest(schema, modules);
    workflow.register(t);
    return t;
  }

  it("stores the graph and replaces it on a rerun", async () => {
    const t = setup();
    const { tenantId, jobId } = await seed(t, "fund-a");
    const first = graphRows(buildRefGraph(LPA));
    await t.mutation(internal.references.replaceGraph, { tenantId, jobId, nodes: first.nodes, edges: first.edges });
    await t.mutation(internal.references.replaceGraph, { tenantId, jobId, nodes: first.nodes, edges: first.edges });
    const stored = await t.query(internal.references.forJob, { tenantId, jobId });
    expect(stored.nodes).toHaveLength(first.nodes.length);
    expect(stored.edges).toHaveLength(first.edges.length);
    const override = stored.edges.find((e) => e.type === "overrides");
    expect(override).toMatchObject({ scope: "one_lp", precedence: 2 });
  });

  it("does not show a graph to another tenant", async () => {
    const t = setup();
    const a = await seed(t, "fund-a");
    const b = await seed(t, "fund-b");
    const rows = graphRows(buildRefGraph(LPA));
    await t.mutation(internal.references.replaceGraph, { tenantId: a.tenantId, jobId: a.jobId, nodes: rows.nodes, edges: rows.edges });
    const seen = await t.query(internal.references.forJob, { tenantId: b.tenantId, jobId: a.jobId });
    expect(seen).toEqual({ nodes: [], edges: [] });
  });
});
