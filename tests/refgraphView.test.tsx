import { registerCore, sessionIdentity } from "@convex-dev/auth/test";
import { registerPassword } from "@convex-dev/auth/components/password/test";
import { registerUsername } from "@convex-dev/auth/components/username/test";
import workflow from "@convex-dev/workflow/test";
import { convexTest } from "convex-test";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api, internal } from "../convex/_generated/api";
import type { Id } from "../convex/_generated/dataModel";
import schema from "../convex/schema";
import { buildRefGraph } from "../src/lib/refgraph";
import { graphRows } from "../src/lib/refgraphRows";
import { buildRefFlow, columnsFor, edgeLabel, EDGE_TYPES, sectionText } from "../src/lib/refgraphView";
import { ReferencePanel } from "../src/ui/ReferenceGraph";

const modules = import.meta.glob("../convex/**/*.*s");
const PASSWORD = "correct horse battery staple";

const LPA = `
1. Definitions
"Hurdle Rate" means 8 percent.
2. Carry
Carry is 20 percent over the Hurdle Rate, subject to Section 3.
3. Limits
Carry is capped as in Section 4.
4. Cap
The cap is 25 percent. See Section 3.
5. Side Letter
This side letter changes Section 2.
`;

const rows = graphRows(buildRefGraph(LPA));

describe("reference graph layout", () => {
  it("places each node once and keeps a cycle between sections 3 and 4", () => {
    const flow = buildRefFlow(rows.nodes, [...rows.edges, { type: "uses", from: "4", to: "3" }, { type: "uses", from: "3", to: "4" }]);
    const spots = new Set(flow.nodes.map((n) => `${n.position.x}:${n.position.y}`));
    expect(spots.size).toBe(rows.nodes.length);
    expect(flow.edges.filter((e) => e.source === "3" && e.target === "4").length).toBeGreaterThan(0);
    expect(flow.edges.filter((e) => e.source === "4" && e.target === "3").length).toBeGreaterThan(0);
  });

  it("drops an edge whose section is not a node", () => {
    const flow = buildRefFlow(rows.nodes, [{ type: "uses", from: "1", to: "99" }]);
    expect(flow.edges).toEqual([]);
  });

  it("gives each edge its type and an override label with scope and precedence", () => {
    const flow = buildRefFlow(rows.nodes, rows.edges);
    const types = new Set(flow.edges.map((e) => e.data.type));
    expect([...types].every((t) => EDGE_TYPES.includes(t))).toBe(true);
    expect(types.has("overrides")).toBe(true);
    expect(edgeLabel({ type: "overrides", from: "5", to: "2", scope: "one_lp", precedence: 2 })).toBe("overrides, one LP, precedence 2");
    expect(edgeLabel({ type: "subject-to", from: "2", to: "3" })).toBe("subject-to");
  });

  it("limits the columns", () => {
    expect(columnsFor(0)).toBe(1);
    expect(columnsFor(500)).toBe(6);
  });
});

describe("section text", () => {
  it("cuts the section from the pages with the node offsets", () => {
    const pages = [{ text: LPA.slice(0, 40) }, { text: LPA.slice(40) }];
    const joined = pages.map((p) => p.text).join("\n\n");
    const graph = buildRefGraph(joined);
    const carry = graph.sections.find((s) => s.id === "2");
    if (!carry) throw new Error("Section 2 is missing.");
    expect(sectionText(pages, carry)).toContain("Carry is 20 percent");
  });
});

describe("reference panel", () => {
  it("renders the legend, the screen reader list and a hint for the synthetic LPA", () => {
    const html = renderToStaticMarkup(<ReferencePanel nodes={rows.nodes} edges={rows.edges} pages={[{ page: 1, text: LPA }]} />);
    expect(html).toContain("Section references");
    expect(html).toContain("overrides");
    expect(html).toContain("2. Carry");
    expect(html).toContain("Select a section to read its text.");
  });
});

describe("views.referenceGraph", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubEnv("ENVIRONMENT", "e2e");
    vi.stubEnv("CONVEX_CLOUD_URL", "http://127.0.0.1:3210");
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.useRealTimers();
  });

  async function member(t: ReturnType<typeof convexTest>, username: string, tenantId: Id<"tenants">) {
    const result = await t.mutation(api.auth.signUpWithUsernamePassword, { username, password: PASSWORD });
    if (result.status !== "complete") throw new Error("Sign-up failed.");
    await t.run(async (ctx) => {
      const last = (await ctx.db.query("users").collect()).at(-1);
      if (!last) throw new Error("No user row.");
      await ctx.db.patch(last._id, { tenantId, role: "member", testUser: false });
    });
    return t.withIdentity(sessionIdentity(result.tokens));
  }

  it("returns the graph to its tenant and nothing to another tenant", async () => {
    const t = convexTest(schema, modules);
    registerCore(t);
    registerPassword(t);
    registerUsername(t);
    workflow.register(t);
    const a = await t.mutation(internal.tenants.create, { slug: "fund-a", name: "A" });
    const b = await t.mutation(internal.tenants.create, { slug: "fund-b", name: "B" });
    const jobId = await t.run(async (ctx) => {
      const storageId = await ctx.storage.store(new Blob(["x"]));
      return ctx.db.insert("jobs", { tenantId: a, storageId, filename: "a.pdf", sha256: "a", status: "extracting" });
    });
    await t.mutation(internal.references.replaceGraph, { tenantId: a, jobId, nodes: rows.nodes, edges: rows.edges });
    const asA = await member(t, "user-a", a);
    const asB = await member(t, "user-b", b);
    const seenA = await asA.query(api.views.referenceGraph, { jobId });
    expect(seenA.nodes).toHaveLength(rows.nodes.length);
    expect(seenA.edges.find((e) => e.type === "overrides")).toMatchObject({ scope: "one_lp", precedence: 2 });
    expect(await asB.query(api.views.referenceGraph, { jobId })).toEqual({ nodes: [], edges: [] });
  });
});
