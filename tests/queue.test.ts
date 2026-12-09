import { describe, expect, it } from "vitest";
import { ageMs, queueDepthFields, statusesOf, summarizeQueue, type QueueRow, type Taken } from "../src/lib/queue";
import type { DocStatus } from "../src/lib/docStatus";

const row = (id: string, status: DocStatus, t: number, extra: Partial<QueueRow> = {}): QueueRow => ({ _id: id, _creationTime: t, filename: `${id}.pdf`, status, ...extra });
const taken = (status: DocStatus, rows: QueueRow[]): Taken => ({ status, rows });

describe("summarizeQueue", () => {
  const input = {
    taken: [
      taken("uploaded", [row("u1", "uploaded", 5)]),
      taken("scanning", [row("s1", "scanning", 4, { stage: "scan" })]),
      taken("parsing", [row("p1", "parsing", 6, { stage: "parse" })]),
      taken("needs_review", [row("r1", "needs_review", 3)]),
      taken("quarantined", [row("q1", "quarantined", 2)]),
      taken("failed", [row("f1", "failed", 1, { error: "boom" }), row("f2", "failed", 9)]),
      taken("approved", [row("a1", "approved", 0)]),
    ],
    oldestWaitingAt: 5,
    limit: 10,
    listed: 20,
  };

  it("counts each group from the status rows", () => {
    const counts = Object.fromEntries(summarizeQueue(input).groups.map((g) => [g.group, g.count]));
    expect(counts).toEqual({ waiting: 1, running: 2, review: 1, held: 1, failed: 2, finished: 1 });
  });

  it("lists failed jobs newest first with their last error", () => {
    const { failed } = summarizeQueue(input);
    expect(failed.map((f) => f.jobId)).toEqual(["f2", "f1"]);
    expect(failed[1]?.error).toBe("boom");
    expect(failed[0]?.error).toBeNull();
  });

  it("lists running jobs with the current stage", () => {
    const { running } = summarizeQueue(input);
    expect(running.map((r) => [r.jobId, r.stage])).toEqual([["p1", "parse"], ["s1", "scan"]]);
  });

  it("marks limit reached and never counts past the limit", () => {
    const many = Array.from({ length: 4 }, (_, i) => row(`f${i}`, "failed", i));
    const s = summarizeQueue({ taken: [taken("failed", many)], oldestWaitingAt: null, limit: 3, listed: 2 });
    expect(s.groups).toEqual([{ group: "failed", count: 3, limitReached: true }]);
    expect(s.failed).toHaveLength(2);
  });

  it("does not mark the limit when rows equal the limit", () => {
    const rows = Array.from({ length: 3 }, (_, i) => row(`f${i}`, "failed", i));
    const s = summarizeQueue({ taken: [taken("failed", rows)], oldestWaitingAt: null, limit: 3, listed: 5 });
    expect(s.groups[0]).toEqual({ group: "failed", count: 3, limitReached: false });
  });

  it("joins the limit flag of several statuses in one group", () => {
    const rows = (s: DocStatus, n: number) => Array.from({ length: n }, (_, i) => row(`${s}${i}`, s, i));
    const s = summarizeQueue({ taken: [taken("scanning", rows("scanning", 2)), taken("parsing", rows("parsing", 4))], oldestWaitingAt: null, limit: 3, listed: 5 });
    expect(s.groups).toEqual([{ group: "running", count: 5, limitReached: true }]);
  });
});

describe("queue helpers", () => {
  it("builds the wide event fields", () => {
    const s = summarizeQueue({ taken: [taken("uploaded", [row("u", "uploaded", 1)]), taken("failed", [row("f", "failed", 2), row("g", "failed", 3)])], oldestWaitingAt: 1, limit: 1, listed: 5 });
    expect(queueDepthFields(s)).toEqual({ waiting: 1, running: 0, review: 0, held: 0, failed: 1, limit_reached: true });
  });

  it("computes the age of the oldest waiting job", () => {
    expect(ageMs(null, 100)).toBeNull();
    expect(ageMs(40, 100)).toBe(60);
    expect(ageMs(200, 100)).toBe(0);
  });

  it("lists the statuses of the active groups", () => {
    expect(statusesOf(["waiting", "held"])).toEqual(["uploaded", "scan_hold", "quarantined"]);
  });
});
