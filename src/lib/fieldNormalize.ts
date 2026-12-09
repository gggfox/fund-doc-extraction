import { guard, type GuardResult } from "./guards";
import { numbersIn } from "./normalize";
import { collectFields } from "./verify";

const close = (a: number, b: number) => Math.abs(a - b) < 1e-9;

export function normalizeDoc(doc: Record<string, unknown>): { doc: Record<string, unknown>; guards: GuardResult[] } {
  const copy = structuredClone(doc);
  const rescaled: string[] = [];
  for (const [path, f] of collectFields(copy)) {
    const value = f.value;
    if (typeof value !== "number" || f.evidence === null) continue;
    const nums = numbersIn(f.evidence.quote);
    if (nums.some((n) => close(n, value))) continue;
    const scaled = nums.find((n) => close(n / 100, value));
    if (scaled !== undefined) {
      f.value = scaled;
      rescaled.push(path);
    }
  }
  return { doc: copy, guards: [guard("numbers_normalized", true, `${rescaled.length} rescaled${rescaled.length ? `: ${rescaled.join(", ")}` : ""}`)] };
}
