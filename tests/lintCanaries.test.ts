import { ESLint } from "eslint";
import { describe, expect, it } from "vitest";

const eslint = new ESLint({ cwd: process.cwd() });

async function rules(code: string, filePath: string): Promise<string[]> {
  const [res] = await eslint.lintText(code, { filePath });
  return (res?.messages ?? []).map((m) => m.ruleId ?? "parse-error");
}

describe("lint canaries", { timeout: 30_000 }, () => {
  it("rejects a Convex import in the pure core", async () => {
    const found = await rules('import { v } from "convex/values";\nexport const x = v;\n', "src/lib/review.ts");
    expect(found).toContain("no-restricted-imports");
  });

  it("rejects a server module import in a route", async () => {
    const found = await rules('import { openRouterClient } from "../lib/llm";\nexport const x = openRouterClient;\n', "src/routes/review.tsx");
    expect(found).toContain("no-restricted-imports");
  });

  it("rejects a server module import in the UI", async () => {
    const found = await rules('import { openRouterClient } from "../lib/llm";\nexport const x = openRouterClient;\n', "src/ui/Badge.tsx");
    expect(found).toContain("no-restricted-imports");
  });

  it("rejects a raw public Convex builder outside the guard", async () => {
    const found = await rules('import { query } from "./_generated/server";\nexport const x = query;\n', "convex/jobs.ts");
    expect(found).toContain("no-restricted-imports");
  });

  it.each(["internalQuery", "internalMutation"])("rejects a raw %s outside the unscoped files", async (name) => {
    const found = await rules(`import { ${name} } from "./_generated/server";\nexport const x = ${name};\n`, "convex/jobs.ts");
    expect(found).toContain("no-restricted-imports");
  });

  it("allows internal builders in the unscoped files and internal actions anywhere", async () => {
    expect(await rules('import { internalMutation } from "./_generated/server";\nexport const x = internalMutation;\n', "convex/migrations.ts")).not.toContain("no-restricted-imports");
    expect(await rules('import { internalAction } from "./_generated/server";\nexport const x = internalAction;\n', "convex/jobs.ts")).not.toContain("no-restricted-imports");
  });

  it("rejects a raw public builder in the unscoped files", async () => {
    const found = await rules('import { query } from "./_generated/server";\nexport const x = query;\n', "convex/users.ts");
    expect(found).toContain("no-restricted-imports");
  });

  it("rejects a spec that skips the e2e sign-in fixture", async () => {
    const found = await rules('import { test } from "@playwright/test";\nexport const x = test;\n', "e2e/smoke.spec.ts");
    expect(found).toContain("no-restricted-imports");
  });

  it("rejects a floating promise", async () => {
    const found = await rules("export async function f() {}\nexport function g() {\n  f();\n}\n", "src/lib/review.ts");
    expect(found).toContain("@typescript-eslint/no-floating-promises");
  });

  it("rejects console.log in the core", async () => {
    const found = await rules('export const f = () => console.log("x");\n', "src/lib/review.ts");
    expect(found).toContain("no-console");
  });
  it("rejects a non-null assertion", async () => {
    const found = await rules("export const f = (a: string[]) => a[0]!;\n", "src/lib/review.ts");
    expect(found).toContain("@typescript-eslint/no-non-null-assertion");
  });

  it("rejects a type cast", async () => {
    const found = await rules("export const f = (a: unknown) => a as string;\n", "src/lib/review.ts");
    expect(found).toContain("@typescript-eslint/consistent-type-assertions");
  });

  it("rejects a double cast in a test", async () => {
    const found = await rules("export const f = (a: number) => a as unknown as string;\n", "tests/docStatus.test.ts");
    expect(found).toContain("@typescript-eslint/consistent-type-assertions");
  });

  it("allows as const", async () => {
    const found = await rules('export const f = ["a"] as const;\n', "src/lib/review.ts");
    expect(found).not.toContain("@typescript-eslint/consistent-type-assertions");
  });

  it("rejects a nested ternary", async () => {
    const found = await rules("export const f = (a: number) => (a > 1 ? 1 : a > 0 ? 2 : 3);\n", "src/lib/review.ts");
    expect(found).toContain("no-nested-ternary");
  });

  it("rejects a condition that is always true", async () => {
    const found = await rules("export const f = (a: string) => (a !== undefined ? 1 : 2);\n", "src/lib/review.ts");
    expect(found).toContain("@typescript-eslint/no-unnecessary-condition");
  });

  it("rejects || where ?? is meant", async () => {
    const found = await rules("export const f = (a: string | null) => a || 'x';\n", "src/lib/review.ts");
    expect(found).toContain("@typescript-eslint/prefer-nullish-coalescing");
  });

  it("rejects a switch that misses a case", async () => {
    const code = 'type K = "a" | "b";\nexport function f(k: K): number {\n  switch (k) {\n    case "a":\n      return 1;\n  }\n  return 0;\n}\n';
    expect(await rules(code, "src/lib/review.ts")).toContain("@typescript-eslint/switch-exhaustiveness-check");
  });

  it("rejects five parameters", async () => {
    const found = await rules("export const f = (a: number, b: number, c: number, d: number, e: number) => a + b + c + d + e;\n", "src/lib/review.ts");
    expect(found).toContain("max-params");
  });

  it("rejects a function over 80 lines", async () => {
    const body = Array.from({ length: 81 }, (_, i) => `  const v${i} = ${i};`).join("\n");
    const found = await rules(`export function f() {\n${body}\n}\n`, "src/lib/review.ts");
    expect(found).toContain("max-lines-per-function");
  });

  it("rejects a direct process.env read", async () => {
    const found = await rules('export const k = process.env["A"];\n', "src/lib/review.ts");
    expect(found).toContain("no-restricted-properties");
  });

  it("allows process.env in the Convex env module", async () => {
    const found = await rules("export const k = process.env;\n", "convex/env.ts");
    expect(found).not.toContain("no-restricted-properties");
  });

  it("rejects screen text in an e2e spec", async () => {
    const code = 'export const f = (p: any) => p.getByRole("button", { name: "Save" });\n';
    expect(await rules(code, "e2e/smoke.spec.ts")).toContain("no-restricted-syntax");
    expect(await rules('export const f = (p: any) => p.getByText("Save");\n', "e2e/smoke.spec.ts")).toContain("no-restricted-syntax");
  });

  it("allows copy variables in an e2e spec", async () => {
    const code = 'export const f = (p: any, t: string) => p.getByText(t);\n';
    expect(await rules(code, "e2e/smoke.spec.ts")).not.toContain("no-restricted-syntax");
  });

  it("rejects literal UI text in JSX", async () => {
    expect(await rules("export const A = () => <p>Hello there</p>;\n", "src/ui/Badge.tsx")).toContain("no-restricted-syntax");
    expect(await rules('export const A = () => <p>{"Hello there"}</p>;\n', "src/ui/Badge.tsx")).toContain("no-restricted-syntax");
    expect(await rules('export const A = () => <input aria-label="Name" />;\n', "src/routes/review.tsx")).toContain("no-restricted-syntax");
  });

  it("flags literal text in the evals page, with no allow list", async () => {
    expect(await rules("export const A = () => <p>Hello there</p>;\n", "src/ui/evals/EvalsPage.tsx")).toContain("no-restricted-syntax");
  });

  it("allows copy keys and symbols in JSX", async () => {
    expect(await rules('export const A = (p: { t: string }) => <p>{p.t}</p>;\n', "src/ui/Badge.tsx")).not.toContain("no-restricted-syntax");
    expect(await rules("export const A = () => <span>-</span>;\n", "src/ui/Badge.tsx")).not.toContain("no-restricted-syntax");
  });
});
