import { describe, expect, it } from "vitest";
import {
  DOC_STATUSES,
  docStatusMachine,
  canDocEvent,
  InvalidTransitionError,
  nextDocStatus,
  type DocEvent,
  type DocStatus,
} from "../src/lib/docStatus";

const EVENTS: Record<DocEvent["type"], DocEvent> = {
  INGESTED: { type: "INGESTED" },
  SCAN_CLEAN: { type: "SCAN_CLEAN" },
  SCAN_HOLD: { type: "SCAN_HOLD" },
  SCAN_RETRY: { type: "SCAN_RETRY" },
  QUARANTINE: { type: "QUARANTINE" },
  PARSED: { type: "PARSED" },
  SPLIT: { type: "SPLIT" },
  CLASSIFIED: { type: "CLASSIFIED" },
  EXTRACTED: { type: "EXTRACTED" },
  REVIEWED: { type: "REVIEWED", issueCount: 1 },
  CORRECTED: { type: "CORRECTED", issueCount: 1 },
  APPROVE: { type: "APPROVE" },
  REJECT: { type: "REJECT" },
  FAIL: { type: "FAIL" },
  RETRY: { type: "RETRY" },
  RERUN: { type: "RERUN" },
};
const CLEAN: { REVIEWED: DocEvent; CORRECTED: DocEvent } = {
  REVIEWED: { type: "REVIEWED", issueCount: 0 },
  CORRECTED: { type: "CORRECTED", issueCount: 0 },
};

type Row = [DocStatus, DocEvent["type"], DocStatus];
const VALID: Row[] = [
  ["uploaded", "INGESTED", "scanning"],
  ["scanning", "SCAN_CLEAN", "parsing"],
  ["scanning", "SCAN_HOLD", "scan_hold"],
  ["scanning", "QUARANTINE", "quarantined"],
  ["scanning", "FAIL", "failed"],
  ["scan_hold", "SCAN_RETRY", "scanning"],
  ["scan_hold", "QUARANTINE", "quarantined"],
  ["scan_hold", "FAIL", "failed"],
  ["scan_hold", "RERUN", "uploaded"],
  ["quarantined", "RERUN", "uploaded"],
  ["uploaded", "FAIL", "failed"],
  ["parsing", "PARSED", "classifying"],
  ["parsing", "FAIL", "failed"],
  ["classifying", "SPLIT", "split"],
  ["split", "RERUN", "uploaded"],
  ["split", "FAIL", "failed"],
  ["classifying", "CLASSIFIED", "extracting"],
  ["classifying", "REVIEWED", "needs_review"],
  ["classifying", "FAIL", "failed"],
  ["extracting", "EXTRACTED", "verifying"],
  ["extracting", "REVIEWED", "needs_review"],
  ["extracting", "FAIL", "failed"],
  ["verifying", "REVIEWED", "needs_review"],
  ["verifying", "FAIL", "failed"],
  ["needs_review", "CORRECTED", "needs_review"],
  ["needs_review", "APPROVE", "approved"],
  ["needs_review", "REJECT", "rejected"],
  ["needs_review", "RERUN", "uploaded"],
  ["approved", "RERUN", "uploaded"],
  ["rejected", "RERUN", "uploaded"],
  ["failed", "RETRY", "uploaded"],
];

describe("docStatus machine", () => {
  it.each(VALID)("%s + %s -> %s", (from, event, to) => {
    expect(nextDocStatus(from, EVENTS[event])).toBe(to);
  });

  it("approves a clean review", () => {
    expect(nextDocStatus("verifying", CLEAN.REVIEWED)).toBe("approved");
  });

  it("approves a correction that clears every issue", () => {
    expect(nextDocStatus("needs_review", CLEAN.CORRECTED)).toBe("approved");
  });

  it("throws on every invalid transition", () => {
    const valid = new Set(VALID.map(([s, e]) => `${s}:${e}`));
    let checked = 0;
    for (const from of DOC_STATUSES) {
      for (const event of Object.values(EVENTS)) {
        if (valid.has(`${from}:${event.type}`)) continue;
        expect(() => nextDocStatus(from, event), `${from} + ${event.type}`).toThrow(InvalidTransitionError);
        checked++;
      }
    }
    expect(checked).toBe(DOC_STATUSES.length * Object.keys(EVENTS).length - VALID.length);
  });

  it("names the status and event in the error", () => {
    expect(() => nextDocStatus("approved", EVENTS.PARSED)).toThrow("PARSED from approved");
  });

  it("lists exactly the states of the machine", () => {
    expect(Object.keys(docStatusMachine.config.states ?? {}).sort()).toEqual([...DOC_STATUSES].sort());
  });

  it("reports which events a status accepts", () => {
    expect(canDocEvent("failed", EVENTS.RETRY)).toBe(true);
    expect(canDocEvent("approved", EVENTS.FAIL)).toBe(false);
  });

  it("starts at uploaded", () => {
    expect(docStatusMachine.config.initial).toBe("uploaded");
  });

  it("reaches approved and needs_review from uploaded", () => {
    const steps: DocEvent[] = [EVENTS.INGESTED, EVENTS.SCAN_CLEAN, EVENTS.PARSED, EVENTS.CLASSIFIED, EVENTS.EXTRACTED];
    const at = steps.reduce<DocStatus>((s, e) => nextDocStatus(s, e), "uploaded");
    expect(at).toBe("verifying");
    expect(nextDocStatus(at, CLEAN.REVIEWED)).toBe("approved");
    expect(nextDocStatus(at, EVENTS.REVIEWED)).toBe("needs_review");
  });
});
