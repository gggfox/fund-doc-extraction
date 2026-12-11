import type { Issue } from "./types";
import { collectFields, normalize } from "./verify";

const close = (a: number, b: number) => Math.abs(a - b) < 1e-9;

const canonical = (value: unknown): unknown => (typeof value === "string" ? normalize(value) : value);

export function valuesAgree(a: unknown, b: unknown): boolean {
  if (typeof a === "number" && typeof b === "number") return close(a, b);
  return JSON.stringify(canonical(a)) === JSON.stringify(canonical(b));
}

export function compareDocs(primary: unknown, secondary: unknown, paths: readonly string[]): Issue[] {
  const first = new Map(collectFields(primary));
  const second = new Map(collectFields(secondary));
  return paths.flatMap((path) => {
    const a = first.get(path);
    const b = second.get(path);
    if (!a || !b || valuesAgree(a.value, b.value)) return [];
    return [{ path, code: "model_disagreement", message: "The two models give different values for this field." }];
  });
}
