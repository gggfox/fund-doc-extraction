import { getNextSnapshot, setup } from "xstate";

export const DOC_STATUSES = [
  "uploaded",
  "parsing",
  "classifying",
  "extracting",
  "verifying",
  "needs_review",
  "approved",
  "rejected",
  "failed",
] as const;
export type DocStatus = (typeof DOC_STATUSES)[number];

export type DocEvent =
  | { type: "INGESTED" }
  | { type: "PARSED" }
  | { type: "CLASSIFIED" }
  | { type: "EXTRACTED" }
  | { type: "REVIEWED"; issueCount: number }
  | { type: "CORRECTED"; issueCount: number }
  | { type: "APPROVE" }
  | { type: "REJECT" }
  | { type: "FAIL" }
  | { type: "RETRY" }
  | { type: "RERUN" };

const clean = ({ event }: { event: DocEvent }) => !("issueCount" in event) || event.issueCount === 0;

export const docStatusMachine = setup({
  types: { events: {} as DocEvent },
  guards: { clean },
}).createMachine({
  id: "docStatus",
  initial: "uploaded",
  states: {
    uploaded: { on: { INGESTED: "parsing", FAIL: "failed" } },
    parsing: { on: { PARSED: "classifying", FAIL: "failed" } },
    classifying: { on: { CLASSIFIED: "extracting", REVIEWED: "needs_review", FAIL: "failed" } },
    extracting: { on: { EXTRACTED: "verifying", REVIEWED: "needs_review", FAIL: "failed" } },
    verifying: {
      on: {
        REVIEWED: [{ guard: "clean", target: "approved" }, { target: "needs_review" }],
        FAIL: "failed",
      },
    },
    needs_review: {
      on: {
        CORRECTED: [{ guard: "clean", target: "approved" }, { target: "needs_review", reenter: true }],
        APPROVE: "approved",
        REJECT: "rejected",
        RERUN: "uploaded",
      },
    },
    approved: { on: { RERUN: "uploaded" } },
    rejected: { on: { RERUN: "uploaded" } },
    failed: { on: { RETRY: "uploaded" } },
  },
});

export class InvalidTransitionError extends Error {
  constructor(
    readonly from: DocStatus,
    readonly event: DocEvent["type"],
  ) {
    super(`Invalid status change: ${event} from ${from}.`);
    this.name = "InvalidTransitionError";
  }
}

export function nextDocStatus(from: DocStatus, event: DocEvent): DocStatus {
  const snapshot = docStatusMachine.resolveState({ value: from });
  if (!snapshot.can(event)) throw new InvalidTransitionError(from, event.type);
  return getNextSnapshot(docStatusMachine, snapshot, event).value;
}

export function canDocEvent(from: DocStatus, event: DocEvent): boolean {
  return docStatusMachine.resolveState({ value: from }).can(event);
}
