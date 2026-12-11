import { CONFIG } from "../config";

export type RunLite = { docType: string; status: "complete" | "needs_review"; day: string; issueCodes: string[] };

export type Rate = { total: number; complete: number; rate: number | null };
export type ApprovalStats = {
  overall: Rate;
  byType: (Rate & { docType: string })[];
  byDay: (Rate & { day: string })[];
  byCode: { code: string; runs: number; rate: number }[];
};

export const dayOf = (ms: number): string => new Date(ms).toISOString().slice(0, 10);

const rateOf = (runs: readonly RunLite[]): Rate => {
  const complete = runs.filter((r) => r.status === "complete").length;
  return { total: runs.length, complete, rate: runs.length === 0 ? null : complete / runs.length };
};

function groupBy(runs: readonly RunLite[], key: (r: RunLite) => string): [string, RunLite[]][] {
  const groups = new Map<string, RunLite[]>();
  for (const r of runs) groups.set(key(r), [...(groups.get(key(r)) ?? []), r]);
  return [...groups].sort(([a], [b]) => a.localeCompare(b));
}

function codeRates(runs: readonly RunLite[]): ApprovalStats["byCode"] {
  const counts = new Map<string, number>();
  for (const r of runs) for (const code of new Set(r.issueCodes)) counts.set(code, (counts.get(code) ?? 0) + 1);
  return [...counts]
    .map(([code, n]) => ({ code, runs: n, rate: n / runs.length }))
    .sort((a, b) => b.runs - a.runs || a.code.localeCompare(b.code))
    .slice(0, CONFIG.limits.metricCodeRows);
}

export function approvalStats(runs: readonly RunLite[]): ApprovalStats {
  return {
    overall: rateOf(runs),
    byType: groupBy(runs, (r) => r.docType).map(([docType, rs]) => ({ docType, ...rateOf(rs) })),
    byDay: groupBy(runs, (r) => r.day).slice(-CONFIG.limits.metricDays).map(([day, rs]) => ({ day, ...rateOf(rs) })),
    byCode: codeRates(runs),
  };
}
