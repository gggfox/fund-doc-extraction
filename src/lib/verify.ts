import { CONFIG } from "../config";
import { guard, type GuardResult } from "./guards";
import { numbersIn } from "./normalize";
import type { ExtractedField, Issue, Page } from "./types";

export function normalize(s: string): string {
  return s
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/\s+/g, " ")
    .trim();
}

function bigrams(s: string): Map<string, number> {
  const m = new Map<string, number>();
  for (let i = 0; i < s.length - 1; i++) {
    const g = s.slice(i, i + 2);
    m.set(g, (m.get(g) ?? 0) + 1);
  }
  return m;
}

function dice(a: Map<string, number>, aLen: number, b: string): number {
  const bg = bigrams(b);
  let overlap = 0;
  for (const [g, n] of bg) overlap += Math.min(n, a.get(g) ?? 0);
  const total = aLen + Math.max(b.length - 1, 0);
  return total === 0 ? 0 : (2 * overlap) / total;
}

export function quoteSimilarity(quote: string, pageText: string): number {
  const q = normalize(quote);
  const p = normalize(pageText);
  if (q.length === 0) return 0;
  if (p.includes(q)) return 1;
  if (q.length > CONFIG.limits.fuzzyMaxQuoteChars) return 0;
  const qb = bigrams(q);
  const qLen = Math.max(q.length - 1, 0);
  const step = Math.max(1, Math.ceil(Math.max(p.length - q.length, 1) / CONFIG.limits.fuzzyMaxWindows));
  let best = 0;
  for (let i = 0; i + q.length <= p.length; i += step) {
    best = Math.max(best, dice(qb, qLen, p.slice(i, i + q.length)));
  }
  return best;
}

function isField(x: unknown): x is ExtractedField {
  return (
    typeof x === "object" &&
    x !== null &&
    "status" in x &&
    "evidence" in x &&
    "confidence" in x &&
    "value" in x
  );
}

export function collectFields(node: unknown, path = ""): [string, ExtractedField][] {
  if (isField(node)) return [[path, node]];
  if (Array.isArray(node)) return node.flatMap((n, i) => collectFields(n, `${path}[${i}]`));
  if (typeof node === "object" && node !== null) {
    return Object.entries(node).flatMap(([k, v]) => collectFields(v, path ? `${path}.${k}` : k));
  }
  return [];
}

export function verifyField(path: string, f: ExtractedField, pages: Page[]): Issue[] {
  const issues: Issue[] = [];
  const add = (code: string, message: string) => issues.push({ path, code, message });
  if (f.status === "ambiguous") add("ambiguous", "Value is ambiguous.");
  if (f.status === "found") {
    if (f.value === null) add("missing_value", "Status is found but value is null.");
    if (f.evidence === null) {
      add("missing_evidence", "Status is found but evidence is null.");
    } else {
      const { evidence } = f;
      const page = pages.find((p) => p.page === evidence.page);
      if (!page) {
        add("bad_page", `Page ${f.evidence.page} does not exist.`);
      } else if (quoteSimilarity(f.evidence.quote, page.text) < CONFIG.thresholds.minQuoteSimilarity) {
        add("quote_not_on_page", `Quote not found on page ${f.evidence.page}.`);
      }
    }
    const value = f.value;
    if (typeof value === "number" && f.evidence !== null) {
      const inQuote = numbersIn(f.evidence.quote).some((n) => Math.abs(n - value) < 1e-9);
      if (!inQuote) add("value_not_in_quote", "Number does not match the number in the quote.");
    }
    if (f.confidence < CONFIG.thresholds.minFieldConfidence) {
      add("low_confidence", `Confidence ${f.confidence} is below the limit.`);
    }
  }
  return issues;
}

export function verify(
  doc: unknown,
  pages: Page[],
  rules: (doc: unknown) => Issue[],
): Issue[] {
  const fieldIssues = collectFields(doc).flatMap(([path, f]) => verifyField(path, f, pages));
  return [...fieldIssues, ...rules(doc)];
}

const FIELD_GUARDS: [name: string, codes: string[]][] = [
  ["value_present", ["missing_value", "missing_evidence"]],
  ["evidence_on_page", ["bad_page", "quote_not_on_page"]],
  ["value_in_quote", ["value_not_in_quote"]],
  ["confidence_ok", ["low_confidence"]],
  ["not_ambiguous", ["ambiguous"]],
];

export function fieldGuards(path: string, issues: Issue[]): GuardResult[] {
  const codes = new Set(issues.filter((i) => i.path === path).map((i) => i.code));
  return FIELD_GUARDS.map(([name, own]) => {
    const hit = own.find((c) => codes.has(c));
    return guard(name, hit === undefined, hit);
  });
}

export const EVIDENCE_CODES = new Set(["missing_evidence", "bad_page", "quote_not_on_page", "value_not_in_quote"]);
