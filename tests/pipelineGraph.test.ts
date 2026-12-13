import { describe, expect, it } from "vitest";
import {
  buildPipelineGraph,
  columnsForWidth,
  gridPosition,
  handlesFor,
  humanCountFor,
  nodeStatus,
  summarizeGraph,
  tracePath,
  traceState,
} from "../src/lib/pipelineGraph";
import { STAGES } from "../src/lib/stages/types";
import { pipelineView, type StepRow } from "../src/lib/stepProgress";

const row = (step: StepRow["step"], extra: Partial<StepRow> = {}): StepRow => ({
  step,
  state: "succeeded",
  attempts: 1,
  startedAt: 1,
  durationMs: 20,
  guards: [],
  idempotentHits: 0,
  ...extra,
});

describe("buildPipelineGraph", () => {
  it("makes one node per stage and a chain of edges", () => {
    const g = buildPipelineGraph({ steps: pipelineView([], 0), jobStatus: "uploaded", humanCount: 0, columns: 5 });
    expect(g.nodes.map((n) => n.id)).toEqual([...STAGES]);
    expect(g.edges).toHaveLength(STAGES.length - 1);
    expect(g.edges[0]).toMatchObject({ source: "ingest", target: "scan", sourceHandle: "s-r", targetHandle: "t-l" });
    expect(g.nodes.every((n) => n.data.status === "pending")).toBe(true);
  });

  it("marks the running step and animates the edge into it", () => {
    const steps = pipelineView([row("ingest"), row("scan", { state: "running", attempts: 1 })], 0);
    const g = buildPipelineGraph({ steps, jobStatus: "scanning", humanCount: 0, columns: 5 });
    expect(g.nodes[1]?.data.status).toBe("running");
    expect(g.edges[0]?.data.state).toBe("run");
    expect(g.edges[1]?.data.state).toBe("queued");
  });

  it("carries start time, end time and error for the step details", () => {
    const steps = pipelineView([row("ingest", { startedAt: 1000, finishedAt: 1500, durationMs: 500, state: "failed", error: "E_FAIL" })], 0);
    const g = buildPipelineGraph({ steps, jobStatus: "failed", humanCount: 0, columns: 5 });
    expect(g.nodes[0]?.data).toMatchObject({ startedAt: 1000, finishedAt: 1500, durationMs: 500, error: "E_FAIL" });
    expect(g.nodes[1]?.data).toMatchObject({ startedAt: null, finishedAt: null, error: null });
  });

  it("counts retries from attempts", () => {
    const steps = pipelineView([row("ingest"), row("scan", { attempts: 3 })], 0);
    const g = buildPipelineGraph({ steps, jobStatus: "parsing", humanCount: 0, columns: 5 });
    expect(g.nodes[1]?.data.retries).toBe(2);
    expect(summarizeGraph(g.nodes, 0, 0).retries).toBe(2);
  });

  it("shows the quarantine and hold states on the scan step", () => {
    const steps = pipelineView([row("ingest"), row("scan", { state: "failed", error: "EICAR" })], 0);
    const q = buildPipelineGraph({ steps, jobStatus: "quarantined", humanCount: 0, columns: 5 });
    expect(q.nodes[1]?.data.status).toBe("quarantined");
    expect(q.edges[1]?.data.state).toBe("failed");
    const h = buildPipelineGraph({ steps, jobStatus: "scan_hold", humanCount: 0, columns: 5 });
    expect(h.nodes[1]?.data.status).toBe("held");
  });

  it("marks the human step as waiting and counts flagged fields", () => {
    const done = STAGES.slice(0, 8).map((s) => row(s));
    const g = buildPipelineGraph({ steps: pipelineView(done, 0), jobStatus: "needs_review", humanCount: 3, columns: 5 });
    const review = g.nodes.find((n) => n.id === "review");
    expect(review?.data).toMatchObject({ human: true, status: "waiting", humanCount: 3 });
    expect(g.edges.find((e) => e.target === "review")?.data.state).toBe("review");
    expect(g.nodes.filter((n) => n.data.human)).toHaveLength(1);
  });

  it("carries guard and dedupe badges", () => {
    const steps = pipelineView(
      [row("ingest"), row("evidence", { guards: [{ name: "evidence_check", passed: false }] })],
      2,
    );
    const g = buildPipelineGraph({ steps, jobStatus: "extracting", humanCount: 0, columns: 5 });
    expect(g.nodes[0]?.data.badges).toEqual([{ label: "deduped x2", ok: true }]);
    expect(g.nodes[4]?.data.badges).toEqual([{ label: "evidence fail", ok: false }]);
    expect(summarizeGraph(g.nodes, 2, 0)).toMatchObject({ guardsPassed: 1, guardsFailed: 1, dedupeHits: 2, doneSteps: 2, totalSteps: 10 });
  });
});

describe("layout", () => {
  it("runs a snake: the second row goes right to left", () => {
    expect(gridPosition(0, 5).x).toBeLessThan(gridPosition(4, 5).x);
    expect(gridPosition(5, 5).x).toBe(gridPosition(4, 5).x);
    expect(gridPosition(9, 5).x).toBe(gridPosition(0, 5).x);
    expect(gridPosition(5, 5).y).toBeGreaterThan(gridPosition(4, 5).y);
  });

  it("picks handles for forward, turn and backward links", () => {
    expect(handlesFor(0, 5)).toEqual({ sourceHandle: "s-r", targetHandle: "t-l" });
    expect(handlesFor(4, 5)).toEqual({ sourceHandle: "s-b", targetHandle: "t-t" });
    expect(handlesFor(6, 5)).toEqual({ sourceHandle: "s-l", targetHandle: "t-r" });
    expect(handlesFor(0, 1)).toEqual({ sourceHandle: "s-b", targetHandle: "t-t" });
  });

  it("chooses columns from the width", () => {
    expect([columnsForWidth(1200), columnsForWidth(700), columnsForWidth(300)]).toEqual([5, 3, 2]);
  });
});

describe("tracePath", () => {
  it("draws a straight line, a vertical line and a 45 degree jog", () => {
    expect(tracePath(0, 10, 100, 10)).toBe("M0 10H100");
    expect(tracePath(10, 0, 10, 50)).toBe("M10 0V50");
    expect(tracePath(0, 0, 100, 40)).toBe("M0 0H30L70 40V40H100");
    expect(tracePath(100, 0, 0, 40)).toBe("M100 0H70L30 40V40H0");
  });
});

describe("status helpers", () => {
  it("maps step state to node status", () => {
    const [first] = pipelineView([row("ingest", { state: "failed" })], 0);
    expect(first && nodeStatus(first, "failed")).toBe("failed");
  });
  it("gives trace states", () => {
    expect(traceState("done", "done", 0)).toBe("done");
    expect(traceState("failed", "pending", 0)).toBe("failed");
    expect(traceState("done", "waiting", 0)).toBe("queued");
  });
  it("counts open issues only while a person must act", () => {
    expect(humanCountFor("needs_review", [1, 2])).toBe(2);
    expect(humanCountFor("approved", [1, 2])).toBe(0);
    expect(humanCountFor("needs_review", undefined)).toBe(0);
  });
});
