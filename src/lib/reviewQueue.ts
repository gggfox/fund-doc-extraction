import { UNKNOWN_VARIANT_CODE } from "./lpaVariant";
import { collectFields } from "./verify";
import { parseIssues, type ExtractedField, type Issue } from "./types";

export type ReviewItem = { path: string; field: ExtractedField; issues: Issue[] };

export function reviewItems(fields: unknown, issues: Issue[]): ReviewItem[] {
  const byPath = new Map<string, Issue[]>();
  for (const i of issues) byPath.set(i.path, [...(byPath.get(i.path) ?? []), i]);
  return collectFields(fields)
    .filter(([path]) => byPath.has(path))
    .map(([path, field]) => ({ path, field, issues: byPath.get(path) ?? [] }));
}

export function variantIssue(issues: Issue[]): Issue | undefined {
  return issues.find((i) => i.code === UNKNOWN_VARIANT_CODE);
}

export function inReviewQueue(job: { status: string; fields?: unknown; issues?: unknown }): boolean {
  if (job.status !== "needs_review") return false;
  const issues = parseIssues(job.issues);
  return reviewItems(job.fields, issues).length > 0 || variantIssue(issues) !== undefined;
}

export function formatValue(value: unknown): string {
  if (value === null || value === undefined) return "";
  return typeof value === "string" ? value : JSON.stringify(value);
}

export function parseCorrection(original: unknown, text: string): { ok: true; value: unknown } | { ok: false; error: string } {
  const t = text.trim();
  if (t === "") return { ok: false, error: "Enter a value." };
  if (typeof original === "number") {
    const n = Number(t.replace(/,/g, ""));
    return Number.isFinite(n) ? { ok: true, value: n } : { ok: false, error: "Enter a number." };
  }
  if (typeof original === "boolean") {
    if (t === "true" || t === "false") return { ok: true, value: t === "true" };
    return { ok: false, error: "Enter true or false." };
  }
  return { ok: true, value: t };
}
