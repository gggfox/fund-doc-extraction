import type { z } from "zod";
import { isRecord } from "./isRecord";

export function normalizeNumber(s: string): number | null {
  const t = s.trim();
  const m = /^\(?\s*[$€£]?\s*(-?\d[\d,]*(?:\.\d+)?|-?\.\d+)\s*(%|x)?\s*\)?$/i.exec(t);
  if (!m) return null;
  const n = Number((m[1] ?? "").replace(/,/g, ""));
  if (!Number.isFinite(n)) return null;
  return t.startsWith("(") && t.endsWith(")") ? -n : n;
}

export function numbersIn(text: string): number[] {
  const out: number[] = [];
  for (const m of text.matchAll(/\(?[$€£]?-?\d[\d,]*(?:\.\d+)?%?\)?/g)) {
    const n = normalizeNumber(m[0]);
    if (n === null) continue;
    out.push(n);
    if (n < 0 && m[0].startsWith("(") && m[0].endsWith(")")) out.push(-n);
  }
  return out;
}

function setPath(root: unknown, path: PropertyKey[], value: unknown): void {
  let node = root;
  for (const key of path.slice(0, -1)) node = isRecord(node) ? node[key] : undefined;
  const last = path.at(-1);
  if (last !== undefined && isRecord(node)) node[last] = value;
}

export function parseWithNumberCoercion(schema: z.ZodType, json: unknown): unknown {
  const first = schema.safeParse(json);
  if (first.success) return first.data;
  const copy = structuredClone(json);
  let changed = false;
  for (const issue of first.error.issues) {
    if (issue.code !== "invalid_type" || issue.expected !== "number") continue;
    let node: unknown = copy;
    for (const key of issue.path) node = isRecord(node) ? node[key] : undefined;
    if (typeof node !== "string") continue;
    const n = normalizeNumber(node);
    if (n === null) continue;
    setPath(copy, [...issue.path], n);
    changed = true;
  }
  if (!changed) return schema.parse(json);
  return schema.parse(copy);
}
