import { CONFIG } from "../config";

export type GuardResult = { name: string; passed: boolean; detail?: string };

export const guard = (name: string, passed: boolean, detail?: string): GuardResult => ({
  name,
  passed,
  ...(detail === undefined ? {} : { detail: detail.slice(0, CONFIG.limits.eventErrorChars) }),
});

export function guardSummary(guards: GuardResult[]): { passed: number; failed: string[] } {
  const failed = guards.filter((g) => !g.passed).map((g) => g.name);
  return { passed: guards.length - failed.length, failed };
}
