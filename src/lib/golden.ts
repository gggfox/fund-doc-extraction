import { CONFIG } from "../config";
import { LabelFileSchema, type Label, type LabelFile } from "./labels";
import { safeEqual } from "./safeEqual";
import type { DocType } from "./types";
import { collectFields } from "./verify";

const { limits } = CONFIG;

export type GoldenStatus = Label["status"];

export type Candidate = {
  path: string;
  status: GoldenStatus;
  value: unknown;
  page?: number;
  quote?: string;
  note?: string;
};

export type GoldenRow = Candidate & {
  sample: string;
  docType: DocType;
  verified: boolean;
  verifiedBy?: string;
  verifiedAt?: number;
  createdBy: string;
  createdAt: number;
};

export type SkipReason = "verified" | "invalid" | "limit" | "no_evidence";
export type Skipped = { path: string; reason: SkipReason };

export function sampleKeyForSha(sha256: string): string {
  return `doc-${sha256.replace(/[^a-zA-Z0-9]/g, "").slice(0, 16)}`;
}

const CONTROL_CHARS = /\p{Cc}/u;

export function cleanReviewer(name: string): string {
  const clean = name.trim().replace(/\s+/g, " ");
  if (clean === "") throw new Error("Enter your name before you change a label.");
  if (clean.length > limits.maxReviewerChars) throw new Error(`The name is longer than ${limits.maxReviewerChars} characters.`);
  if (CONTROL_CHARS.test(clean)) throw new Error("The name has a control character.");
  return clean;
}

export function authorizeImport(token: string, expected: string | undefined): void {
  if (!expected) throw new Error("EVAL_INGEST_TOKEN is not set in the Convex environment.");
  if (!safeEqual(token, expected)) throw new Error("Invalid eval ingest token.");
}

export function invalidReason(c: Candidate): string | null {
  if (c.path.length === 0 || c.path.length > limits.maxGoldenPathChars) return "The path is empty or too long.";
  if (c.quote !== undefined && c.quote.length > limits.maxGoldenQuoteChars) return `The quote is longer than ${limits.maxGoldenQuoteChars} characters.`;
  if (c.note !== undefined && c.note.length > limits.maxGoldenNoteChars) return `The note is longer than ${limits.maxGoldenNoteChars} characters.`;
  if (c.page !== undefined && (!Number.isInteger(c.page) || c.page < 1)) return "The page must be a whole number from 1.";
  return null;
}

export function candidatesFromFields(fields: unknown, paths: string[]): { candidates: Candidate[]; skipped: Skipped[] } {
  const byPath = new Map(collectFields(fields));
  const candidates: Candidate[] = [];
  const skipped: Skipped[] = [];
  for (const path of new Set(paths)) {
    const f = byPath.get(path);
    if (!f) {
      skipped.push({ path, reason: "invalid" });
    } else if (f.status === "found" && f.evidence === null) {
      skipped.push({ path, reason: "no_evidence" });
    } else {
      candidates.push({
        path,
        status: f.status,
        value: f.value ?? null,
        ...(f.evidence ? { page: f.evidence.page, quote: f.evidence.quote } : {}),
      });
    }
  }
  return { candidates, skipped };
}

export type ExistingRef<Id extends string> = { id: Id; path: string; verified: boolean };
export type AddPlan<Id extends string> = {
  insert: Candidate[];
  update: { id: Id; candidate: Candidate }[];
  skipped: Skipped[];
};

export function planAdd<Id extends string>(existing: ExistingRef<Id>[], incoming: Candidate[]): AddPlan<Id> {
  if (incoming.length > limits.listGoldenLabels) throw new Error(`Add at most ${limits.listGoldenLabels} labels at once.`);
  const byPath = new Map(existing.map((e) => [e.path, e]));
  const plan: AddPlan<Id> = { insert: [], update: [], skipped: [] };
  let count = existing.length;
  for (const candidate of incoming) {
    const known = byPath.get(candidate.path);
    if (invalidReason(candidate) !== null) {
      plan.skipped.push({ path: candidate.path, reason: "invalid" });
    } else if (known?.verified) {
      plan.skipped.push({ path: candidate.path, reason: "verified" });
    } else if (known) {
      plan.update.push({ id: known.id, candidate });
    } else if (count >= limits.maxGoldenPerSample) {
      plan.skipped.push({ path: candidate.path, reason: "limit" });
    } else {
      plan.insert.push(candidate);
      count += 1;
    }
  }
  return plan;
}

export type ImportRow = Candidate & { sample: string; docType: DocType };

export function planImport(files: LabelFile[], existingKeys: ReadonlySet<string>): { insert: ImportRow[]; skipped: number } {
  const total = files.reduce((n, f) => n + f.labels.length, 0);
  if (total > limits.maxGoldenImport) throw new Error(`Import at most ${limits.maxGoldenImport} labels at once.`);
  const seen = new Set(existingKeys);
  const perSample = new Map<string, number>();
  for (const key of seen) {
    const sample = key.split("\u0000")[0] ?? "";
    perSample.set(sample, (perSample.get(sample) ?? 0) + 1);
  }
  const insert: ImportRow[] = [];
  let skipped = 0;
  for (const f of files) {
    for (const l of f.labels) {
      const key = rowKey(f.sample, l.path);
      const candidate = toCandidate(l);
      const count = perSample.get(f.sample) ?? 0;
      if (seen.has(key) || invalidReason(candidate) !== null || count >= limits.maxGoldenPerSample) {
        skipped += 1;
      } else {
        seen.add(key);
        perSample.set(f.sample, count + 1);
        insert.push({ ...candidate, sample: f.sample, docType: f.docType });
      }
    }
  }
  return { insert, skipped };
}

export const rowKey = (sample: string, path: string) => `${sample}\u0000${path}`;

export function toCandidate(l: Label): Candidate {
  return {
    path: l.path,
    status: l.status,
    value: l.value ?? null,
    ...(l.page === undefined ? {} : { page: l.page }),
    ...(l.quote === undefined ? {} : { quote: l.quote }),
    ...(l.note === undefined ? {} : { note: l.note }),
  };
}

export type VerifyChange = { verified: boolean; verifiedBy?: string; verifiedAt?: number };

export function verifyChange(row: Pick<GoldenRow, "verified">, verified: boolean, reviewer: string, now: number): VerifyChange | null {
  if (row.verified === verified) return null;
  if (!verified) return { verified: false };
  return { verified: true, verifiedBy: cleanReviewer(reviewer), verifiedAt: now };
}

export function assertRemovable(row: Pick<GoldenRow, "verified">): void {
  if (row.verified) throw new Error("Remove the verification before you delete a verified label.");
}

export function rowToLabel(r: GoldenRow): Label {
  return {
    path: r.path,
    status: r.status,
    value: r.value,
    ...(r.quote === undefined ? {} : { quote: r.quote }),
    ...(r.page === undefined ? {} : { page: r.page }),
    ...(r.note === undefined ? {} : { note: r.note }),
    verified: r.verified,
  };
}

export function mergeEvalLabels(fileLabels: Label[], verifiedRows: GoldenRow[]): Label[] {
  const verified = verifiedRows.filter((r) => r.verified);
  return verified.length === 0 ? fileLabels : verified.map(rowToLabel);
}

export function exportLabelFiles(rows: GoldenRow[], existing: LabelFile[]): LabelFile[] {
  const bySample = new Map<string, GoldenRow[]>();
  for (const r of rows.filter((x) => x.verified)) bySample.set(r.sample, [...(bySample.get(r.sample) ?? []), r]);
  const files: LabelFile[] = [];
  for (const [sample, verifiedRows] of [...bySample].sort(([a], [b]) => a.localeCompare(b))) {
    const base = existing.find((f) => f.sample === sample);
    const labels = new Map((base?.labels ?? []).map((l) => [l.path, l]));
    for (const r of [...verifiedRows].sort((a, b) => a.path.localeCompare(b.path))) labels.set(r.path, rowToLabel(r));
    const first = verifiedRows[0];
    if (!first) continue;
    const file: LabelFile = {
      sample,
      docType: base?.docType ?? first.docType,
      ...(base?.note === undefined ? {} : { note: base.note }),
      ...(base?.formVariant === undefined ? {} : { formVariant: base.formVariant }),
      labels: [...labels.values()],
    };
    LabelFileSchema.parse(file);
    files.push(file);
  }
  return files;
}

export function labelFileName(sample: string): string {
  return `${sample.replace(/[^a-zA-Z0-9_-]/g, "-")}.json`;
}
