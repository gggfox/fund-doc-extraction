export type Tone = "ok" | "review" | "bad" | "run" | "idle";
export type ToneIcon = "check" | "person" | "alert" | "run" | "lock" | "dot";

export type StatusTone = { tone: Tone; icon: ToneIcon };

const TONES: Record<string, StatusTone> = {
  approved: { tone: "ok", icon: "check" },
  complete: { tone: "ok", icon: "check" },
  found: { tone: "ok", icon: "check" },
  needs_review: { tone: "review", icon: "person" },
  ambiguous: { tone: "review", icon: "person" },
  scan_hold: { tone: "review", icon: "person" },
  quarantined: { tone: "bad", icon: "lock" },
  scan_unauthorized: { tone: "review", icon: "alert" },
  scan_unavailable: { tone: "review", icon: "alert" },
  failed: { tone: "bad", icon: "alert" },
  rejected: { tone: "bad", icon: "alert" },
  not_found: { tone: "bad", icon: "alert" },
  running: { tone: "run", icon: "run" },
  scanning: { tone: "run", icon: "run" },
  parsing: { tone: "run", icon: "run" },
  classifying: { tone: "run", icon: "run" },
  extracting: { tone: "run", icon: "run" },
  verifying: { tone: "run", icon: "run" },
};

const IDLE: StatusTone = { tone: "idle", icon: "dot" };

export function statusTone(status: string): StatusTone {
  return TONES[status] ?? IDLE;
}

export const RUNNING_STATUSES: ReadonlySet<string> = new Set(["uploaded", "scanning", "parsing", "classifying", "extracting", "verifying"]);
