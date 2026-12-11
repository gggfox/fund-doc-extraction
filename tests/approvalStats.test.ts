import { describe, expect, it } from "vitest";
import { approvalStats, dayOf, type RunLite } from "../src/lib/approvalStats";

const DAY = 86_400_000;
const run = (docType: string, status: RunLite["status"], day: number, issueCodes: string[] = []): RunLite => ({
  docType,
  status,
  day: dayOf(day * DAY),
  issueCodes,
});

describe("approvalStats", () => {
  const runs = [
    run("w9", "complete", 1),
    run("w9", "needs_review", 1, ["low_confidence", "model_disagreement"]),
    run("lpa", "needs_review", 2, ["model_disagreement"]),
    run("lpa", "complete", 2),
  ];

  it("gives the auto-approved rate overall, by type and by day", () => {
    const s = approvalStats(runs);
    expect(s.overall).toEqual({ total: 4, complete: 2, rate: 0.5 });
    expect(s.byType.map((t) => [t.docType, t.rate])).toEqual([["lpa", 0.5], ["w9", 0.5]]);
    expect(s.byDay.map((d) => [d.day, d.total])).toEqual([["1970-01-02", 2], ["1970-01-03", 2]]);
  });

  it("gives the share of runs for each issue code, highest first", () => {
    const s = approvalStats(runs);
    expect(s.byCode).toEqual([
      { code: "model_disagreement", runs: 2, rate: 0.5 },
      { code: "low_confidence", runs: 1, rate: 0.25 },
    ]);
  });

  it("counts a code once for each run", () => {
    const s = approvalStats([run("w9", "needs_review", 1, ["a", "a"])]);
    expect(s.byCode).toEqual([{ code: "a", runs: 1, rate: 1 }]);
  });

  it("gives a null rate when there are no runs", () => {
    expect(approvalStats([]).overall).toEqual({ total: 0, complete: 0, rate: null });
  });
});
