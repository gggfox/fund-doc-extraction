import type { DocStatus } from "./docStatus";

export const QUEUE_GROUPS = {
  waiting: ["uploaded"],
  running: ["scanning", "parsing", "classifying", "extracting", "verifying"],
  review: ["needs_review"],
  held: ["scan_hold", "quarantined"],
  failed: ["failed"],
  finished: ["approved", "rejected"],
} as const satisfies Record<string, readonly DocStatus[]>;

export type QueueGroup = keyof typeof QUEUE_GROUPS;

export const QUEUE_GROUP_ORDER: readonly QueueGroup[] = ["waiting", "running", "review", "held", "failed", "finished"];

export const ACTIVE_GROUPS: readonly QueueGroup[] = ["waiting", "running", "review", "held", "failed"];

export function statusesOf(groups: readonly QueueGroup[]): DocStatus[] {
  return groups.flatMap((g) => QUEUE_GROUPS[g]);
}

export type QueueRow = {
  _id: string;
  _creationTime: number;
  filename: string;
  status: DocStatus;
  stage?: string | undefined;
  error?: string | undefined;
  errorCode?: string | undefined;
};

export type Taken = { status: DocStatus; rows: QueueRow[] };

export type GroupCount = { group: QueueGroup; count: number; limitReached: boolean };

export type FailedItem = { jobId: string; filename: string; error: string | null; createdAt: number };
export type HeldItem = { jobId: string; filename: string; status: DocStatus; errorCode: string | null; createdAt: number };
export type RunningItem = { jobId: string; filename: string; status: DocStatus; stage: string | null; createdAt: number };

export type QueueSummary = {
  limit: number;
  groups: GroupCount[];
  oldestWaitingAt: number | null;
  failed: FailedItem[];
  held: HeldItem[];
  running: RunningItem[];
};

export type SummaryInput = {
  taken: readonly Taken[];
  oldestWaitingAt: number | null;
  limit: number;
  listed: number;
};

const GROUP_BY_STATUS = new Map<DocStatus, QueueGroup>(QUEUE_GROUP_ORDER.flatMap((g) => statusesOf([g]).map((s): [DocStatus, QueueGroup] => [s, g])));

function groupOf(status: DocStatus): QueueGroup | null {
  return GROUP_BY_STATUS.get(status) ?? null;
}

function newestFirst(rows: readonly QueueRow[], listed: number): QueueRow[] {
  return [...rows].sort((a, b) => b._creationTime - a._creationTime).slice(0, listed);
}

export function summarizeQueue({ taken, oldestWaitingAt, limit, listed }: SummaryInput): QueueSummary {
  const totals = new Map<QueueGroup, { count: number; limitReached: boolean }>();
  for (const { status, rows } of taken) {
    const group = groupOf(status);
    if (!group) continue;
    const prior = totals.get(group) ?? { count: 0, limitReached: false };
    totals.set(group, {
      count: prior.count + Math.min(rows.length, limit),
      limitReached: prior.limitReached || rows.length > limit,
    });
  }
  const groups = QUEUE_GROUP_ORDER.filter((g) => totals.has(g)).map((group): GroupCount => ({ group, ...(totals.get(group) ?? { count: 0, limitReached: false }) }));
  const rowsOf = (group: QueueGroup) => taken.filter((t) => groupOf(t.status) === group).flatMap((t) => t.rows.slice(0, limit));
  return {
    limit,
    groups,
    oldestWaitingAt,
    failed: newestFirst(rowsOf("failed"), listed).map((r) => ({ jobId: r._id, filename: r.filename, error: r.error ?? null, createdAt: r._creationTime })),
    held: newestFirst(rowsOf("held"), listed).map((r) => ({ jobId: r._id, filename: r.filename, status: r.status, errorCode: r.errorCode ?? null, createdAt: r._creationTime })),
    running: newestFirst(rowsOf("running"), listed).map((r) => ({
      jobId: r._id,
      filename: r.filename,
      status: r.status,
      stage: r.stage ?? null,
      createdAt: r._creationTime,
    })),
  };
}

export function queueDepthFields(summary: QueueSummary): Record<string, number | boolean> {
  const countOf = (g: QueueGroup) => summary.groups.find((x) => x.group === g)?.count ?? 0;
  return {
    waiting: countOf("waiting"),
    running: countOf("running"),
    review: countOf("review"),
    held: countOf("held"),
    failed: countOf("failed"),
    limit_reached: summary.groups.some((g) => g.limitReached),
  };
}

export function ageMs(oldestAt: number | null, now: number): number | null {
  return oldestAt === null ? null : Math.max(0, now - oldestAt);
}
